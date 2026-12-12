/**
 * The authentication lifecycle against the local stack's real Auth and database: a visitor,
 * the first intentional action, a returning user, an expired or revoked session, Auth being
 * unreachable, overlapping actions, and who can touch which profile.
 *
 * Each "device" is a cookie jar used through @supabase/ssr (see ./cookies.ts). Auth and the
 * database are real; the browser isn't. "Tabs" are two clients on one jar with an in-process lock
 * standing in for Web Locks, so the cross-tab tests are simulated. No test here runs in a real
 * browser (see docs/ARCHITECTURE.md).
 *
 * Local Auth allows 30 anonymous sign-ins an hour per IP, so these tests sign in sparingly.
 */
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { AuthUnavailableError } from "@/lib/auth/errors";
import type { Lock } from "@/lib/auth/locks";
import { DISPLAY_NAME_MAX, NAME_TRIM_CHARS } from "@/lib/displayName";
import { readCurrentUser, supabaseIdentity } from "@/lib/auth/supabase";
import { refreshSession } from "@/lib/supabase/proxy";
import { clientFor, expire, hasAuthCookie, malformRefreshToken, type Jar } from "./cookies";
import { localStack } from "./local-stack";

const PERMISSION_DENIED = "42501";

/** An exclusive lock shared by simulated tabs, standing in for the browser's Web Locks. */
function sharedLock(): Lock {
  let tail: Promise<unknown> = Promise.resolve();
  return (_name, task) => {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
}
const noLock: Lock = (_name, task) => task();

/** A device that signs in by saving a name. */
async function personNamed(name: string): Promise<{ jar: Jar; id: string }> {
  const jar: Jar = new Map();
  const saved = await supabaseIdentity(clientFor(jar), noLock).saveDisplayName(name);
  if (!saved.ok) throw new Error(`Saving ${name} failed: ${saved.error.code}`);
  return { jar, id: saved.data.id };
}

describe("a new visitor", () => {
  it("isn't signed in by visiting", async () => {
    const jar: Jar = new Map();
    expect(await readCurrentUser(clientFor(jar))).toBeNull();
    expect(hasAuthCookie(jar)).toBe(false);
  });

  it("gets an account and a profile at their first action, and is known on the next page load", async () => {
    const jar: Jar = new Map();
    const saved = await supabaseIdentity(clientFor(jar), noLock).saveDisplayName("  Ana  ");
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.data).toEqual({ id: expect.any(String), displayName: "Ana", hasEmail: false });
    expect(hasAuthCookie(jar)).toBe(true);

    // A new client on the same cookies: a reload, or reopening the app later.
    expect(await readCurrentUser(clientFor(jar))).toEqual({ id: saved.data.id, displayName: "Ana", hasEmail: false });
  });

  it("isn't saved, and isn't signed in, with a blank name", async () => {
    const jar: Jar = new Map();
    const saved = await supabaseIdentity(clientFor(jar), noLock).saveDisplayName("   ");
    expect(!saved.ok && saved.error.code).toBe("invalid");
    expect(hasAuthCookie(jar)).toBe(false);
  });
});

describe("one account per device", () => {
  it("overlapping actions in one tab make one account", async () => {
    const jar: Jar = new Map();
    const identity = supabaseIdentity(clientFor(jar), noLock);
    const results = await Promise.all([
      identity.saveDisplayName("Cy"),
      identity.ensureSignedIn(),
      identity.saveDisplayName("Cy"),
      identity.ensureSignedIn(),
    ]);
    const ids = results.map((r) => (r.ok ? ("user" in r.data ? r.data.user.id : r.data.id) : `failed: ${r.error.code}`));
    expect(new Set(ids).size).toBe(1);
    expect((await readCurrentUser(clientFor(jar)))?.id).toBe(ids[0]);
  });

  it("two simulated tabs acting at once make one account", async () => {
    const jar: Jar = new Map(); // tabs share the site's cookies
    const lock = sharedLock(); // and the browser's Web Locks
    const [a, b] = await Promise.all([
      supabaseIdentity(clientFor(jar), lock).saveDisplayName("Dee"),
      supabaseIdentity(clientFor(jar), lock).saveDisplayName("Dee"),
    ]);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.data.id).toBe(b.data.id);
  });

  it("a returning user renames themselves without a new account", async () => {
    const { jar, id } = await personNamed("Eve");
    const renamed = await supabaseIdentity(clientFor(jar), noLock).saveDisplayName("Evie");
    expect(renamed.ok && renamed.data).toEqual({ id, displayName: "Evie", hasEmail: false });
    expect(await readCurrentUser(clientFor(jar))).toEqual({ id, displayName: "Evie", hasEmail: false });
  });
});

describe("sessions over time", () => {
  it("an expired session is refreshed by the proxy, and you're still you", async () => {
    const { jar, id } = await personNamed("Fay");
    const request = new NextRequest("http://localhost:3000/", {
      headers: { cookie: [...expire(jar)].map(([k, v]) => `${k}=${v}`).join("; ") },
    });
    const response = await refreshSession(request, localStack());
    const after: Jar = new Map(response.cookies.getAll().filter((c) => c.value).map((c) => [c.name, c.value]));
    expect(await readCurrentUser(clientFor(after))).toEqual({ id, displayName: "Fay", hasEmail: false });
  });

  it("an expired session refreshes on the next read even without the proxy", async () => {
    const { jar, id } = await personNamed("Gus");
    expect((await readCurrentUser(clientFor(expire(jar))))?.id).toBe(id);
  });

  it("an expired session with a malformed refresh token reads as signed out, not as an error", async () => {
    const { jar } = await personNamed("Hal");
    expect(await readCurrentUser(clientFor(malformRefreshToken(jar)))).toBeNull();
  });

  it("after signing out everywhere, the session ends at its next refresh", async () => {
    const { jar } = await personNamed("Lee");
    const elsewhere: Jar = new Map(jar); // the same session on another device
    const { error } = await clientFor(elsewhere).auth.signOut({ scope: "global" });
    expect(error).toBeNull();
    // Not asserted: whether an unexpired access token is refused before then. With asymmetric
    // signing keys it's verified locally and stays valid until it expires (see readCurrentUser).
    expect(await readCurrentUser(clientFor(expire(jar)))).toBeNull();
  });

  it("when Auth can't be reached, you're not treated as signed out and no account is made", async () => {
    const { jar } = await personNamed("Ivy");
    const unreachable = "http://127.0.0.1:9";
    // A valid session (not expired, so no refresh with retries): checking it still needs Auth.
    await expect(readCurrentUser(clientFor(jar, unreachable))).rejects.toBeInstanceOf(AuthUnavailableError);

    const fresh: Jar = new Map();
    const result = await supabaseIdentity(clientFor(fresh, unreachable), noLock).saveDisplayName("Ivy");
    expect(!result.ok && result.error.code).toBe("unavailable");
    expect(hasAuthCookie(fresh)).toBe(false);
  });
});

describe("names: the app and the database agree", () => {
  it("the database trims each whitespace character the app trims, and refuses names made only of them", async () => {
    const { jar, id } = await personNamed("Max");
    const api = clientFor(jar);
    const notRefused: string[] = [];
    const notTrimmed: string[] = [];
    for (const [i, c] of [...NAME_TRIM_CHARS].entries()) {
      const label = `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
      // Straight to the API, skipping the app's own check.
      const blank = await api.from("profiles").update({ display_name: c.repeat(3) }).eq("id", id);
      if (blank.error?.code !== "23514") notRefused.push(label);
      const saved = await api.from("profiles").update({ display_name: `${c}${c}Max ${i}${c}` }).eq("id", id).select("display_name").single();
      if (saved.error || saved.data?.display_name !== `Max ${i}`) notTrimmed.push(label);
    }
    expect(notRefused).toEqual([]);
    expect(notTrimmed).toEqual([]);
  });

  it("the database counts characters like the app: 50 emoji fit, 51 don't, padding doesn't count", async () => {
    const { jar, id } = await personNamed("Ned");
    const api = clientFor(jar);
    const fits = await api.from("profiles").update({ display_name: `\u3000${"😀".repeat(DISPLAY_NAME_MAX)}\t` }).eq("id", id);
    expect(fits.error).toBeNull();
    const tooLong = await api.from("profiles").update({ display_name: "😀".repeat(DISPLAY_NAME_MAX + 1) }).eq("id", id);
    expect(tooLong.error?.code).toBe("23514");
  });
});

describe("profiles through the API", () => {
  it("you can't read, change, create or delete someone else's profile", async () => {
    const ana = await personNamed("Jo");
    const ben = await personNamed("Kai");
    const asBen = clientFor(ben.jar);

    const read = await asBen.from("profiles").select("display_name").eq("id", ana.id);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);

    const changed = await asBen.from("profiles").update({ display_name: "Hijacked" }).eq("id", ana.id).select("id");
    expect(changed.data).toEqual([]);
    expect((await readCurrentUser(clientFor(ana.jar)))?.displayName).toBe("Jo");

    const forged = await asBen.from("profiles").insert({ id: ana.id, display_name: "Forged" });
    expect(forged.error?.code).toBe(PERMISSION_DENIED);

    const moved = await asBen.from("profiles").update({ id: ana.id } as never).eq("id", ben.id);
    expect(moved.error?.code).toBe(PERMISSION_DENIED);

    const deleted = await asBen.from("profiles").delete().eq("id", ben.id);
    expect(deleted.error?.code).toBe(PERMISSION_DENIED);
    expect((await readCurrentUser(clientFor(ben.jar)))?.displayName).toBe("Kai");
  });
});

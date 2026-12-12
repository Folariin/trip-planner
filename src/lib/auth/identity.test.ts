import { describe, expect, it } from "vitest";
import { createIdentity, type AuthUser, type IdentityAuth, type Lock, type ProfileWrites } from "./identity";

/** A fake Auth that counts sign-ins and keeps one session, like the cookie storage every tab shares. */
function fakeAuth(options: { sessionError?: unknown; signInError?: unknown; delayMs?: number } = {}) {
  let session: { user: AuthUser } | null = null;
  let n = 0;
  const auth: IdentityAuth & { signIns: () => number; session: () => typeof session; drop: () => void } = {
    async getSession() {
      if (options.sessionError) return { data: { session: null }, error: options.sessionError };
      return { data: { session }, error: null };
    },
    async signInAnonymously() {
      n++;
      await new Promise((r) => setTimeout(r, options.delayMs ?? 5));
      if (options.signInError) return { data: { user: null }, error: options.signInError };
      session = { user: { id: `user-${n}`, is_anonymous: true } };
      return { data: { user: session.user }, error: null };
    },
    signIns: () => n,
    session: () => session,
    drop: () => {
      session = null;
    },
  };
  return auth;
}

function fakeProfiles(errors: { insert?: { code?: string }; update?: { code?: string } } = {}) {
  const rows = new Map<string, string>();
  const calls: string[] = [];
  const profiles: ProfileWrites & { rows: typeof rows; calls: typeof calls } = {
    rows,
    calls,
    async insert(id, name) {
      calls.push("insert");
      if (errors.insert) return { error: errors.insert };
      if (rows.has(id)) return { error: { code: "23505" } };
      rows.set(id, name);
      return { error: null };
    },
    async update(id, name) {
      calls.push("update");
      if (errors.update) return { error: errors.update };
      rows.set(id, name);
      return { error: null };
    },
  };
  return profiles;
}

/** An exclusive lock, like a Web Lock: tasks with the same name run one at a time. */
function fakeLock(): Lock {
  let tail: Promise<unknown> = Promise.resolve();
  return (_name, task) => {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
}

describe("signing in", () => {
  it("signs a new visitor in once, at their first action", async () => {
    const auth = fakeAuth();
    const identity = createIdentity(auth, fakeProfiles(), fakeLock());
    expect(auth.signIns()).toBe(0); // creating the identity signs nobody in
    const result = await identity.ensureSignedIn();
    expect(result).toEqual({ ok: true, data: { user: { id: "user-1", is_anonymous: true }, isNew: true } });
    expect(auth.signIns()).toBe(1);
  });

  it("reuses an existing session (a returning user, or a reload)", async () => {
    const auth = fakeAuth();
    await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn();
    const again = await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn(); // a new page, same cookies
    expect(again.ok && again.data).toEqual({ user: { id: "user-1", is_anonymous: true }, isNew: false });
    expect(auth.signIns()).toBe(1);
  });

  it("makes one account when actions overlap in one tab (double taps, concurrent components)", async () => {
    const auth = fakeAuth({ delayMs: 20 });
    const identity = createIdentity(auth, fakeProfiles(), fakeLock());
    const results = await Promise.all([identity.ensureSignedIn(), identity.ensureSignedIn(), identity.saveDisplayName("Kim"), identity.ensureSignedIn()]);
    expect(auth.signIns()).toBe(1);
    const ids = results.map((r) => (r.ok ? ("user" in r.data ? r.data.user.id : r.data.id) : "failed"));
    expect(new Set(ids).size).toBe(1);
  });

  it("makes one account when two tabs act at once (they share the lock and the cookies)", async () => {
    const auth = fakeAuth({ delayMs: 20 });
    const lock = fakeLock();
    const tabA = createIdentity(auth, fakeProfiles(), lock);
    const tabB = createIdentity(auth, fakeProfiles(), lock);
    const [a, b] = await Promise.all([tabA.ensureSignedIn(), tabB.ensureSignedIn()]);
    expect(auth.signIns()).toBe(1);
    expect(a.ok && b.ok && a.data.user.id === b.data.user.id).toBe(true);
  });

  it("starts a new account when the old session is gone (expired and refused by Auth)", async () => {
    const auth = fakeAuth();
    const identity = createIdentity(auth, fakeProfiles(), fakeLock());
    await identity.ensureSignedIn();
    auth.drop();
    const next = await identity.ensureSignedIn();
    expect(next.ok && next.data).toEqual({ user: { id: "user-2", is_anonymous: true }, isNew: true });
  });

  it("doesn't replace a session it couldn't check (Auth unreachable)", async () => {
    const auth = fakeAuth({ sessionError: { name: "AuthRetryableFetchError", status: 0 } });
    const result = await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("unavailable");
    expect(auth.signIns()).toBe(0);
  });

  it("signs in again when Auth says the stored session is invalid", async () => {
    const auth = fakeAuth({ sessionError: { name: "AuthApiError", status: 400, code: "refresh_token_not_found" } });
    const result = await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn();
    expect(result.ok).toBe(true);
    expect(auth.signIns()).toBe(1);
  });
});

describe("failed sign-ins", () => {
  const cases: [string, unknown, string][] = [
    ["rate limited", { name: "AuthApiError", status: 429, code: "over_request_rate_limit" }, "rate_limited"],
    ["anonymous sign-ins turned off", { name: "AuthApiError", status: 422, code: "anonymous_provider_disabled" }, "unavailable"],
    ["network down", { name: "AuthRetryableFetchError", status: 0 }, "unavailable"],
    ["Auth failing", { name: "AuthRetryableFetchError", status: 503 }, "unavailable"],
    ["anything else", { name: "AuthApiError", status: 422, code: "something_new" }, "unauthenticated"],
  ];
  for (const [label, error, code] of cases) {
    it(`reports ${label} as ${code}, and lets you retry`, async () => {
      const auth = fakeAuth({ signInError: error });
      const identity = createIdentity(auth, fakeProfiles(), fakeLock());
      const first = await identity.saveDisplayName("Kim");
      expect(first.ok).toBe(false);
      if (!first.ok) {
        expect(first.error.code).toBe(code);
        expect(first.error.message.length).toBeGreaterThan(0);
      }
      await identity.ensureSignedIn(); // a retry asks Auth again instead of reusing the failure
      expect(auth.signIns()).toBe(2);
    });
  }

  it("turns a thrown error (fetch failed) into a result instead of throwing", async () => {
    const auth = fakeAuth();
    auth.signInAnonymously = async () => {
      throw new TypeError("Failed to fetch");
    };
    const result = await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("unavailable");
  });
});

describe("saving your name", () => {
  it("checks the name before signing anyone in", async () => {
    const auth = fakeAuth();
    const result = await createIdentity(auth, fakeProfiles(), fakeLock()).saveDisplayName("   ");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("invalid");
    expect(auth.signIns()).toBe(0);
  });

  it("creates your profile, trimmed", async () => {
    const profiles = fakeProfiles();
    const result = await createIdentity(fakeAuth(), profiles, fakeLock()).saveDisplayName("  Kim  ");
    expect(result).toEqual({ ok: true, data: { id: "user-1", displayName: "Kim", hasEmail: false } });
    expect(profiles.rows.get("user-1")).toBe("Kim");
  });

  it("renames you when you already have a profile", async () => {
    const profiles = fakeProfiles();
    const identity = createIdentity(fakeAuth(), profiles, fakeLock());
    await identity.saveDisplayName("Kim");
    const renamed = await identity.saveDisplayName("Kimberly");
    expect(renamed.ok && renamed.data.displayName).toBe("Kimberly");
    expect(profiles.rows.get("user-1")).toBe("Kimberly");
    expect(profiles.calls).toEqual(["insert", "insert", "update"]);
  });

  it("reports a name the database refuses as invalid", async () => {
    const result = await createIdentity(fakeAuth(), fakeProfiles({ insert: { code: "23514" } }), fakeLock()).saveDisplayName("Kim");
    expect(!result.ok && result.error.code).toBe("invalid");
  });

  it("reports other database failures without saying the name was saved", async () => {
    const result = await createIdentity(fakeAuth(), fakeProfiles({ insert: { code: "42501" } }), fakeLock()).saveDisplayName("Kim");
    expect(!result.ok && result.error.code).toBe("unavailable");
  });
});

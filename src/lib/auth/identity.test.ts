import { describe, expect, it } from "vitest";
import { createIdentity, type AuthUser, type IdentityAuth, type Lock, type ProfileWrites } from "./identity";

/*
 * These are unit tests with fakes. "Tabs" and "concurrency" here are simulated: a fake Auth
 * whose session stands in for the shared cookies, and a fake exclusive lock standing in for
 * Web Locks. They test this module's logic, not a browser. See locks.test.ts for the fallback
 * lock, and docs/ARCHITECTURE.md for what isn't covered by a real browser test.
 */

/** A fake Auth that counts sign-ins and keeps one session, like the cookie storage every tab shares. */
function fakeAuth(options: { sessionError?: unknown; sessionErrors?: unknown[]; signInError?: unknown; delayMs?: number } = {}) {
  let session: { user: AuthUser } | null = null;
  let n = 0;
  const auth: IdentityAuth & { signIns: () => number; session: () => typeof session; drop: () => void } = {
    async getSession() {
      const queued = options.sessionErrors?.shift();
      if (queued) return { data: { session: null }, error: queued };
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

  it("makes one account when two simulated tabs act at once (a shared fake lock and session)", async () => {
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

  it("fails closed when the existing session can't be checked: no new account", async () => {
    const unknowns: [string, unknown, string][] = [
      ["Auth unreachable", { name: "AuthRetryableFetchError", status: 0 }, "unavailable"],
      ["Auth failing", { name: "AuthRetryableFetchError", status: 503 }, "unavailable"],
      ["rate limited", { name: "AuthApiError", status: 429, code: "over_request_rate_limit" }, "rate_limited"],
      ["a 400 with no code", { name: "AuthApiError", status: 400 }, "unavailable"],
      ["a 401 with no code", { name: "AuthApiError", status: 401 }, "unavailable"],
      ["a code that isn't about the session", { name: "AuthApiError", status: 403, code: "user_banned" }, "unavailable"],
      ["a hook failing", { name: "AuthApiError", status: 500, code: "hook_timeout" }, "unavailable"],
      ["an unknown Auth error", { name: "AuthUnknownError", status: 400 }, "unavailable"],
      ["a plain error", new Error("surprise"), "unavailable"],
    ];
    for (const [, error, code] of unknowns) {
      const auth = fakeAuth({ sessionError: error });
      const result = await createIdentity(auth, fakeProfiles(), fakeLock()).saveDisplayName("Kim");
      expect(!result.ok && result.error.code).toBe(code);
      expect(auth.signIns()).toBe(0);
    }
  });

  it("signs in again only when Auth says the stored session is definitely over", async () => {
    for (const error of [
      { name: "AuthSessionMissingError", status: 400 },
      { name: "AuthApiError", status: 400, code: "refresh_token_not_found" },
      { name: "AuthApiError", status: 400, code: "refresh_token_already_used" },
      { name: "AuthApiError", status: 403, code: "session_not_found" },
      { name: "AuthApiError", status: 404, code: "user_not_found" },
      { name: "AuthApiError", status: 400, code: "validation_failed" }, // a malformed stored refresh token
    ]) {
      const auth = fakeAuth({ sessionError: error });
      const result = await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn();
      expect(result.ok).toBe(true);
      expect(auth.signIns()).toBe(1);
    }
  });

  it("looks again when another tab changed the session mid-refresh, instead of failing or signing in", async () => {
    let reads = 0;
    let signIns = 0;
    const auth: IdentityAuth = {
      async getSession() {
        reads++;
        return reads === 1
          ? { data: { session: null }, error: { name: "AuthRefreshDiscardedError", status: 409 } }
          : { data: { session: { user: { id: "from-other-tab" } } }, error: null };
      },
      async signInAnonymously() {
        signIns++;
        return { data: { user: { id: "duplicate" } }, error: null };
      },
    };
    const result = await createIdentity(auth, fakeProfiles(), fakeLock()).ensureSignedIn();
    expect(result.ok && result.data).toEqual({ user: { id: "from-other-tab" }, isNew: false });
    expect(signIns).toBe(0);
  });
});

describe("failed sign-ins (no session to start with)", () => {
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

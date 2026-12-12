import { describe, expect, it } from "vitest";
import { AuthUnavailableError, SESSION_INVALID_CODES, sessionIsInvalid } from "./errors";
import { readCurrentUser } from "./supabase";

type Claims = { sub: string; email?: string; is_anonymous?: boolean };

/** Just enough of a Supabase client for readCurrentUser. */
function fakeClient(opts: { claims?: Claims | null; claimsError?: unknown; profile?: { display_name: string } | null; profileError?: unknown }) {
  const client = {
    auth: {
      getClaims: async () =>
        opts.claimsError ? { data: null, error: opts.claimsError } : { data: opts.claims ? { claims: opts.claims } : null, error: null },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: opts.profileError ? null : (opts.profile ?? null), error: opts.profileError ?? null }),
        }),
      }),
    }),
  };
  return client as unknown as Parameters<typeof readCurrentUser>[0];
}

describe("readCurrentUser", () => {
  it("is null for a visitor with no session", async () => {
    expect(await readCurrentUser(fakeClient({ claims: null }))).toBeNull();
  });

  it("is null when Auth says the session is definitely over (by error code)", async () => {
    for (const error of [
      { name: "AuthSessionMissingError", status: 400 },
      { name: "AuthInvalidJwtError", status: 400 },
      { name: "AuthApiError", status: 401, code: "bad_jwt" },
      { name: "AuthApiError", status: 403, code: "session_not_found" },
      { name: "AuthApiError", status: 400, code: "refresh_token_not_found" },
      { name: "AuthApiError", status: 400, code: "refresh_token_already_used" },
      { name: "AuthApiError", status: 404, code: "user_not_found" },
    ]) {
      expect(await readCurrentUser(fakeClient({ claimsError: error }))).toBeNull();
    }
  });

  it("throws, rather than treating you as signed out, when Auth can't be reached", async () => {
    for (const error of [
      { name: "AuthRetryableFetchError", status: 0 },
      { name: "AuthRetryableFetchError", status: 503 },
      { name: "AuthApiError", status: 429, code: "over_request_rate_limit" },
      // A 4xx alone doesn't mean signed out: these fail closed.
      { name: "AuthApiError", status: 400 },
      { name: "AuthApiError", status: 401 },
      { name: "AuthApiError", status: 403, code: "user_banned" },
      { name: "AuthApiError", status: 422, code: "unexpected_failure" },
      { name: "AuthUnknownError", status: 400 },
      new Error("something unexpected"),
    ]) {
      await expect(readCurrentUser(fakeClient({ claimsError: error }))).rejects.toBeInstanceOf(AuthUnavailableError);
    }
  });

  it("is null for an account that hasn't saved a name yet", async () => {
    expect(await readCurrentUser(fakeClient({ claims: { sub: "u1", is_anonymous: true }, profile: null }))).toBeNull();
  });

  it("returns you, with your saved name", async () => {
    expect(await readCurrentUser(fakeClient({ claims: { sub: "u1", is_anonymous: true }, profile: { display_name: "Kim" } }))).toEqual({
      id: "u1",
      displayName: "Kim",
      hasEmail: false,
    });
    const linked = await readCurrentUser(fakeClient({ claims: { sub: "u2", email: "k@example.com", is_anonymous: false }, profile: { display_name: "Kim" } }));
    expect(linked?.hasEmail).toBe(true);
  });

  it("throws when the profile can't be read", async () => {
    await expect(readCurrentUser(fakeClient({ claims: { sub: "u1" }, profileError: { code: "57014" } }))).rejects.toBeInstanceOf(AuthUnavailableError);
  });
});

describe("sessionIsInvalid", () => {
  it("goes by Auth's explicit error code, not the HTTP status", () => {
    for (const code of SESSION_INVALID_CODES) expect(sessionIsInvalid({ name: "AuthApiError", status: 400, code })).toBe(true);
    for (const status of [400, 401, 403, 404]) expect(sessionIsInvalid({ name: "AuthApiError", status })).toBe(false);
    expect(sessionIsInvalid({ name: "AuthApiError", status: 403, code: "user_banned" })).toBe(false);
    expect(sessionIsInvalid({ name: "AuthApiError", status: 401, code: "no_authorization" })).toBe(false);
  });

  it("is false for anything that isn't Auth refusing the session", () => {
    expect(sessionIsInvalid(new TypeError("Failed to fetch"))).toBe(false);
    expect(sessionIsInvalid({ name: "AuthRetryableFetchError", status: 503 })).toBe(false);
    expect(sessionIsInvalid({ name: "AuthRefreshDiscardedError", status: 409 })).toBe(false);
    expect(sessionIsInvalid({ name: "SomethingElse", code: "session_not_found" })).toBe(false);
    expect(sessionIsInvalid(null)).toBe(false);
  });
});

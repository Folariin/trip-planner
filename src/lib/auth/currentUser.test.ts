import { describe, expect, it } from "vitest";
import { checkDisplayName } from "../displayName";
import { AuthUnavailableError, meansSignedOut } from "./errors";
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

  it("is null when the session is no longer valid (expired and refused, or revoked)", async () => {
    for (const error of [
      { name: "AuthSessionMissingError", status: 400 },
      { name: "AuthInvalidJwtError", status: 400 },
      { name: "AuthApiError", status: 401, code: "bad_jwt" },
      { name: "AuthApiError", status: 403, code: "session_not_found" },
      { name: "AuthApiError", status: 400, code: "refresh_token_not_found" },
    ]) {
      expect(await readCurrentUser(fakeClient({ claimsError: error }))).toBeNull();
    }
  });

  it("throws, rather than treating you as signed out, when Auth can't be reached", async () => {
    for (const error of [
      { name: "AuthRetryableFetchError", status: 0 },
      { name: "AuthRetryableFetchError", status: 503 },
      { name: "AuthApiError", status: 429, code: "over_request_rate_limit" },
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

describe("meansSignedOut", () => {
  it("is false for anything that isn't Auth refusing the session", () => {
    expect(meansSignedOut(new TypeError("Failed to fetch"))).toBe(false);
    expect(meansSignedOut({ name: "AuthApiError", status: 500 })).toBe(false);
    expect(meansSignedOut(null)).toBe(false);
  });
});

describe("checkDisplayName", () => {
  it("trims, and refuses blank or over-long names", () => {
    expect(checkDisplayName("  Kim ")).toEqual({ ok: true, name: "Kim" });
    expect(checkDisplayName("   ").ok).toBe(false);
    expect(checkDisplayName("x".repeat(50)).ok).toBe(true);
    expect(checkDisplayName("x".repeat(51)).ok).toBe(false);
  });

  it("counts characters like the database (emoji count once)", () => {
    expect(checkDisplayName("😀".repeat(50)).ok).toBe(true);
    expect(checkDisplayName("😀".repeat(51)).ok).toBe(false);
  });
});

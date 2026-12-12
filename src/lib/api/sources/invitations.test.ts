import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { isInviteCode } from "../invite-code";
import type { Database } from "../../supabase/database.types";
import { readTripPreview } from "./invite-reads";
import { joinSupabaseTrip } from "./invite-writes";

const code = "0123456789abcdef";
const userId = "00000000-0000-0000-0000-000000000001";
const tripId = "00000000-0000-0000-0000-000000000002";

function response(payload: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(payload, { status }));
  const client = createClient<Database>("http://localhost:54321", "test", { global: { fetch } });
  return { client, fetch };
}

function identity() {
  return {
    ensureSignedIn: vi.fn().mockResolvedValue({ ok: true, data: { user: { id: userId }, isNew: true } }),
  };
}

it("rejects sample or malformed invite codes and bad names before sign-in", async () => {
  const { client, fetch } = response(tripId);
  const auth = identity();
  await expect(joinSupabaseTrip(client, auth, "lisbon-demo", "Kim")).resolves.toMatchObject({
    ok: false, error: { code: "not_found" },
  });
  await expect(joinSupabaseTrip(client, auth, code, "\u200b\t")).resolves.toMatchObject({
    ok: false, error: { code: "invalid" },
  });
  expect(auth.ensureSignedIn).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("maps only the public preview fields and never falls back to demo", async () => {
  const { client, fetch } = response([{
    name: "Porto", destination: null, start_date: null, end_date: null, member_names: ["Kim", "Kim"],
    trip_id: tripId, invite_code: code, email: "private",
  }]);
  await expect(readTripPreview(client, "lisbon-demo")).resolves.toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  await expect(readTripPreview(client, code)).resolves.toEqual({
    name: "Porto", destination: null, startDate: null, endDate: null, memberNames: ["Kim", "Kim"],
  });
  await expect(readTripPreview(response({ message: "private database detail" }, 503).client, code))
    .rejects.toThrow(/^The invitation could not be loaded$/);
});

it("sends the verified identity and normalized name for a first join", async () => {
  const { client, fetch } = response(tripId);
  const auth = identity();
  const onAttempt = vi.fn(() => expect(fetch).not.toHaveBeenCalled());
  await expect(joinSupabaseTrip(client, auth, code, " \u200bKim ", { onAttempt }))
    .resolves.toEqual({ ok: true, data: { tripId } });
  expect(onAttempt).toHaveBeenCalledExactlyOnceWith(userId);
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    p_invite_code: code, p_display_name: "Kim", p_expected_user: userId,
  });
});

it("preserves the original profile binding when a retry cannot verify its session", async () => {
  const { client, fetch } = response(tripId);
  const auth = identity();
  const onAttempt = vi.fn();
  await expect(joinSupabaseTrip(client, auth, code, "Kim", {
    expectedUser: userId, readUserId: async () => null, onAttempt,
  })).resolves.toMatchObject({ ok: false, error: { code: "recovery_session_required" } });
  await expect(joinSupabaseTrip(client, auth, code, "Kim", {
    expectedUser: userId, readUserId: async () => { throw new Error("offline"); }, onAttempt,
  })).resolves.toMatchObject({ ok: false, error: { code: "unavailable" } });
  expect(onAttempt).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(auth.ensureSignedIn).not.toHaveBeenCalled();
});

it.each([
  [404, "PT404", "not_found"],
  [412, "PT412", "profile_required"],
  [409, "PT409", "recovery_session_required"],
  [410, "PT410", "recovery_account_deleted"],
  [403, "42501", "forbidden"],
  [401, "PGRST301", "forbidden"],
  [403, "other", "forbidden"],
])(
  "maps a known RPC refusal without showing database details",
  async (status, error, resultCode) => {
    const { client } = response({ code: error, message: "private server detail" }, status);
    const result = await joinSupabaseTrip(client, identity(), code);
    expect(result).toMatchObject({ ok: false, error: { code: resultCode } });
    expect(JSON.stringify(result)).not.toContain("private server detail");
  },
);

it("does not treat a foreign-key failure as session loss or sign up on retry", async () => {
  const { client } = response({ code: "23503", message: "Other foreign key" }, 409);
  const auth = identity();
  await expect(joinSupabaseTrip(client, auth, code, "Kim", {
    expectedUser: userId, readUserId: async () => userId,
  })).rejects.toThrow(/^Join outcome is unknown$/);
  expect(auth.ensureSignedIn).not.toHaveBeenCalled();
});

it("leaves an ambiguous response for the shared mutation recovery flow", async () => {
  const { client } = response({ message: "bad gateway" }, 502);
  await expect(joinSupabaseTrip(client, identity(), code)).rejects.toThrow(/^Join outcome is unknown$/);
});

it("accepts legacy and new database codes, while rejecting other lengths", () => {
  expect(isInviteCode("a".repeat(16))).toBe(true);
  expect(isInviteCode("a".repeat(32))).toBe(true);
  for (const code of ["a".repeat(15), "a".repeat(17), "b".repeat(31), "a".repeat(33), "q".repeat(32)]) {
    expect(isInviteCode(code)).toBe(false);
  }
});

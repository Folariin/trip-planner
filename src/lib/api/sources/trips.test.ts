import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import type { Database } from "../../supabase/database.types";
import { mapExpense, mapItem, mapSettlement, readAll } from "./trip-reads";
import { createSupabaseTrip } from "./trip-writes";

const tripId = "00000000-0000-0000-0000-000000000001";
const input = { name: " Porto ", currency: "EUR" };
const user = { id: "00000000-0000-0000-0000-000000000002", displayName: "Organizer", hasEmail: false };
const readUser = () => vi.fn().mockResolvedValue(user);

function writeClient(payload: unknown, status: number) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(payload, { status }));
  return { client: createClient<Database>("http://localhost:54321", "test", { global: { fetch } }), fetch };
}

it("keeps free vs unknown, zero shares, and pending settlement data", () => {
  const item = {
    id: "i", trip_id: tripId, type: "food", status: "planned", title: "Lunch", day: null,
    start_time: "12:15:00", location: null, url: null, notes: null, participant_ids: ["b"], everyone_participates: false,
    created_by: "a", estimated_cost_cents: 0, revision: 2,
  } as const;
  const participants = [...item.participant_ids];
  expect(mapItem({ ...item, participant_ids: participants }))
    .toMatchObject({ estimatedCents: 0, startTime: "12:15", participantIds: ["b"] });
  expect(mapItem({ ...item, estimated_cost_cents: null, participant_ids: [] }).estimatedCents).toBeNull();
  expect(mapExpense({
    id: "e", trip_id: tripId, item_id: null, title: "Lunch", amount_cents: 1, paid_by: "a", split_type: "equal",
    created_by: "a", created_at: "2027-01-01", expense_shares: [{ user_id: "b", share_cents: 0 }],
  })).toMatchObject({ itemId: null, shares: [{ memberId: "b", shareCents: 0 }] });
  expect(mapSettlement({
    id: "s", trip_id: tripId, from_user: "a", to_user: "b", amount_cents: 1, confirmed_at: null,
  })).toMatchObject({ from: "a", to: "b", confirmedAt: null });
  expect(() => mapItem({ ...item, participant_ids: [], estimated_cost_cents: 2 ** 53 }))
    .toThrow(/unsupported amount/);
});

it("validates before auth or the insert", async () => {
  const { client, fetch } = writeClient(tripId, 200);
  const identity = readUser();
  await expect(createSupabaseTrip(client, { ...input, name: " " }, tripId, { readUser: identity }))
    .resolves.toMatchObject({ ok: false, error: { code: "invalid" } });
  expect(identity).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([[409, "PT409", "conflict"], [412, "PT412", "profile_required"], [400, "23514", "invalid"], [403, "42501", "forbidden"], [429, "rate", "rate_limited"]])(
  "maps database or gateway response %s to a safe error",
  async (status, dbCode, code) => {
    const { client } = writeClient({ code: dbCode, message: "private DB detail" }, status);
    const result = await createSupabaseTrip(client, input, tripId, { readUser: readUser() });
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(result)).not.toContain("private DB detail");
  },
);

it("treats an ambiguous reply as unknown and uses the same ID on a retry", async () => {
  const failed = writeClient({ message: "upstream failure" }, 502);
  await expect(createSupabaseTrip(failed.client, input, tripId, { readUser: readUser() })).rejects.toThrow(/outcome is unknown/);
  const recovered = writeClient(tripId, 200);
  await expect(createSupabaseTrip(recovered.client, input, tripId, { readUser: readUser() })).resolves.toEqual({ ok: true, data: { id: tripId } });
  expect(recovered.fetch.mock.calls.map(([, request]) => request?.body))
    .toEqual(failed.fetch.mock.calls.map(([, request]) => request?.body));
});

it("continues even if the API serves less than the requested page size", async () => {
  const all = ["a", "b", "c", "d", "e"];
  const page = vi.fn(async (from: number) => ({ data: all.slice(from, from + 2), count: 5, error: null }));
  await expect(readAll(page, (row) => row)).resolves.toEqual(all);
  expect(page.mock.calls.map(([from]) => from)).toEqual([0, 2, 4]);
});

it.each([
  { data: [], count: 3, error: null },
  { data: ["c"], count: 4, error: null },
  { data: ["b"], count: 3, error: null },
  { data: null, count: null, error: { message: "private database detail" } },
])("rejects a missing, shifting, overlapping, or failed page", async (later) => {
  const page = vi.fn()
    .mockResolvedValueOnce({ data: ["a", "b"], count: 3, error: null })
    .mockResolvedValueOnce(later);
  await expect(readAll<string>(page, (row) => row)).rejects.toThrow(/Trip data/);
});

it("does not persist an unsent draft when a profile is missing or unreachable", async () => {
  const { client, fetch } = writeClient(tripId, 200);
  const onAttempt = vi.fn();
  await expect(createSupabaseTrip(client, input, tripId, { onAttempt, readUser: async () => null }))
    .resolves.toMatchObject({ ok: false, error: { code: "profile_required" } });
  await expect(createSupabaseTrip(client, input, tripId, { onAttempt, readUser: async () => { throw new Error("offline"); } }))
    .resolves.toMatchObject({ ok: false, error: { code: "unavailable" } });
  expect(onAttempt).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("records the submitted payload and owner before sending the RPC", async () => {
  const { client, fetch } = writeClient({}, 502);
  const onAttempt = vi.fn(() => expect(fetch).not.toHaveBeenCalled());
  await expect(createSupabaseTrip(client, { ...input, destination: "  Porto " }, tripId, {
    onAttempt, readUser: readUser(),
  })).rejects.toThrow(/outcome is unknown/);
  expect(onAttempt).toHaveBeenCalledExactlyOnceWith({
    id: tripId, ownerId: user.id, draft: expect.objectContaining({ name: "Porto", destination: "Porto" }),
  });
});

it("keeps a pending request during session loss, a switched profile, or an outage", async () => {
  const { client, fetch } = writeClient(tripId, 200);
  const onAttempt = vi.fn();
  for (const identity of [null, { ...user, id: tripId }]) {
    await expect(createSupabaseTrip(client, input, tripId, {
      ownerId: user.id, onAttempt, readUser: async () => identity,
    })).resolves.toMatchObject({ ok: false, error: { code: "recovery_session_required" } });
  }
  await expect(createSupabaseTrip(client, input, tripId, {
    ownerId: null, onAttempt, readUser: readUser(),
  })).resolves.toMatchObject({ ok: false, error: { code: "recovery_session_required" } });
  await expect(createSupabaseTrip(client, input, tripId, {
    ownerId: user.id, onAttempt, readUser: async () => { throw new Error("offline"); },
  })).resolves.toMatchObject({ ok: false, error: { code: "unavailable" } });
  expect(onAttempt).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

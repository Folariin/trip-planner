import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import type { Database } from "../../supabase/database.types";
import { mapExpense, mapItem, mapSettlement, readAll } from "./trip-reads";
import { createSupabaseTrip } from "./trip-writes";

const tripId = "00000000-0000-0000-0000-000000000001";
const input = { name: " Porto ", currency: "EUR" };
const auth = () => ({
  ensureSignedIn: vi.fn().mockResolvedValue({ ok: true, data: { user: { id: "a" }, isNew: false } }),
});

function writeClient(payload: unknown, status: number) {
  const fetch = vi.fn(async () => Response.json(payload, { status }));
  return { client: createClient<Database>("http://localhost:54321", "test", { global: { fetch } }), fetch };
}

it("keeps free vs unknown, zero shares, and pending settlement data", () => {
  const item = {
    id: "i", trip_id: tripId, type: "food", status: "planned", title: "Lunch", day: null,
    start_time: "12:15:00", location: null, url: null, notes: null, item_participants: [{ user_id: "b" }],
    created_by: "a", estimated_cost_cents: 0,
  } as const;
  const participants = [...item.item_participants];
  expect(mapItem({ ...item, item_participants: participants }))
    .toMatchObject({ estimatedCents: 0, startTime: "12:15", participantIds: ["b"] });
  expect(mapItem({ ...item, estimated_cost_cents: null, item_participants: [] }).estimatedCents).toBeNull();
  expect(mapExpense({
    id: "e", trip_id: tripId, item_id: null, title: "Lunch", amount_cents: 1, paid_by: "a", split_type: "equal",
    created_by: "a", created_at: "2027-01-01", expense_shares: [{ user_id: "b", share_cents: 0 }],
  })).toMatchObject({ itemId: null, shares: [{ memberId: "b", shareCents: 0 }] });
  expect(mapSettlement({
    id: "s", trip_id: tripId, from_user: "a", to_user: "b", amount_cents: 1, confirmed_at: null,
  })).toMatchObject({ from: "a", to: "b", confirmedAt: null });
  expect(() => mapItem({ ...item, item_participants: [], estimated_cost_cents: 2 ** 53 }))
    .toThrow(/unsupported amount/);
});

it("validates before auth or the insert", async () => {
  const { client, fetch } = writeClient(tripId, 200);
  const identity = auth();
  await expect(createSupabaseTrip(client, identity, { ...input, name: " " }, tripId))
    .resolves.toMatchObject({ ok: false, error: { code: "invalid" } });
  expect(identity.ensureSignedIn).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([[409, "PT409", "conflict"], [412, "PT412", "profile_required"], [400, "23514", "invalid"], [403, "42501", "forbidden"], [429, "rate", "rate_limited"]])(
  "maps database or gateway response %s to a safe error",
  async (status, dbCode, code) => {
    const { client } = writeClient({ code: dbCode, message: "private DB detail" }, status);
    const result = await createSupabaseTrip(client, auth(), input, tripId);
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(result)).not.toContain("private DB detail");
  },
);

it("treats an ambiguous reply as unknown and uses the same ID on a retry", async () => {
  const failed = writeClient({ message: "upstream failure" }, 502);
  await expect(createSupabaseTrip(failed.client, auth(), input, tripId)).rejects.toThrow(/outcome is unknown/);
  const recovered = writeClient(tripId, 200);
  await expect(createSupabaseTrip(recovered.client, auth(), input, tripId)).resolves.toEqual({ ok: true, data: { id: tripId } });
  expect(recovered.fetch.mock.calls).toEqual(failed.fetch.mock.calls);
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

import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { writeSupabaseExpenseEnrollment } from "@/lib/api/sources/enrollment-writes";
import type { TripExpense } from "@/lib/api/types";
import { previewEnrollment, shareMap } from "@/lib/expenseEnrollment";
import type { Database } from "@/lib/supabase/database.types";
import { changeMembership, anonymousVisitor, localStack, newUser, seedSettlement } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("joins a fifth participant atomically, matches cent previews, recovers receipts, and authorizes removal", async () => {
  const [owner, a, b, c, guest] = await Promise.all(["Organizer", "Payer", "B", "C", "Guest"].map((name) => newUser(name)));
  const tripId = randomUUID();
  data(await owner.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Enrollment", p_currency: "CAD" }));
  const invite = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  for (const member of [a, b, c, guest]) data(await member.client.rpc("join_trip", { p_invite_code: invite }));
  const read = tripReads(owner.client);
  const itemId = data(await owner.client.rpc("write_itinerary_item", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(),
    p_item: { title: "Housing", type: "stay", status: "booked" },
  }));
  const expense = (title: string, amount: number, custom = false) => owner.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: title, p_amount_cents: amount,
    p_paid_by: a.id, p_member_ids: custom ? [a.id] : [owner.id, a.id, b.id, c.id], p_item_id: itemId,
    ...(custom && { p_custom_shares: [{ user_id: a.id, share_cents: amount }] }),
  }).then(data);
  const lodging = await expense("Lodging", 1001);
  const penny = await expense("Penny", 1);
  const custom = await expense("Custom", 103, true);
  const find = async (id: string) => (await read.listExpenses(tripId)).find((e) => e.id === id)!;
  const make = (e: TripExpense, memberId: string, remove = false) => ({
    expenseId: e.id, revision: e.revision!, shares: shareMap(previewEnrollment(e, memberId, remove)!),
  });
  function request(actorId: string, changes: ReturnType<typeof make>[], removeUser?: string) {
    return { tripId, actorId, requestId: randomUUID(), changes, removeUser };
  }

  const solo = data(await owner.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: "Solo share",
    p_amount_cents: 1, p_paid_by: a.id, p_member_ids: [a.id],
  }));
  expect(await writeSupabaseExpenseEnrollment(owner.client, request(owner.id, [
    { expenseId: solo, revision: 1, shares: {} },
  ], a.id))).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect((await find(solo)).revision).toBe(1);

  await seedSettlement(tripId, b.id, a.id, 7, true);
  await seedSettlement(tripId, c.id, a.id, 5, false);
  const history = await read.listSettlements(tripId);
  const itinerary = await read.listItems(tripId);
  const lodgeBefore = await find(lodging);
  const pennyBefore = await find(penny);
  const changes = [make(lodgeBefore, guest.id), make(pennyBefore, guest.id)];
  const stale = await writeSupabaseExpenseEnrollment(guest.client, request(guest.id, [
    changes[0], { ...changes[1], revision: 999 },
  ]));
  expect(stale).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(await find(lodging)).toEqual(lodgeBefore);
  expect(await find(penny)).toEqual(pennyBefore);
  expect(await writeSupabaseExpenseEnrollment(guest.client, request(guest.id, [make(await find(custom), guest.id)])))
    .toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(await writeSupabaseExpenseEnrollment(anonymousVisitor(), request(guest.id, changes)))
    .toMatchObject({ ok: false, error: { code: "forbidden" } });
  expect(await writeSupabaseExpenseEnrollment(b.client, request(guest.id, changes)))
    .toMatchObject({ ok: false, error: { code: "forbidden" } });
  const otherTrip = randomUUID();
  data(await guest.client.rpc("create_trip", { p_trip_id: otherTrip, p_name: "Other", p_currency: "CAD" }));
  expect(await writeSupabaseExpenseEnrollment(guest.client, { ...request(guest.id, changes), tripId: otherTrip }))
    .toMatchObject({ ok: false, error: { code: "forbidden" } });
  expect(await writeSupabaseExpenseEnrollment(guest.client, request(guest.id, [{
    ...changes[0], shares: { ...changes[0].shares, [guest.id]: 999 },
  }]))).toMatchObject({ ok: false, error: { code: "conflict" } });

  const { url, key } = localStack();
  const { data: { session } } = await guest.client.auth.getSession();
  if (!session) throw new Error("Missing enrollment test session");
  let dropped = false;
  const unreliable = createClient<Database>(url, key, {
    accessToken: async () => session.access_token,
    global: { fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (String(input).endsWith("/rpc/write_expense_enrollment") && response.ok) {
        dropped = true;
        throw new TypeError("Lost response");
      }
      return response;
    } },
  });
  const joined = request(guest.id, changes);
  await expect(writeSupabaseExpenseEnrollment(unreliable, joined)).rejects.toThrow("outcome is unknown");
  expect(dropped).toBe(true);
  expect(await writeSupabaseExpenseEnrollment(guest.client, joined)).toEqual({ ok: true, data: 2 });
  expect(await writeSupabaseExpenseEnrollment(guest.client, { ...joined, changes: [changes[0]] }))
    .toMatchObject({ ok: false, error: { code: "conflict" } });

  const lodgeAfter = await find(lodging);
  for (const [before, after, change] of [[lodgeBefore, lodgeAfter, changes[0]], [pennyBefore, await find(penny), changes[1]]] as const) {
    expect(shareMap(after.shares)).toEqual(change.shares);
    expect(after).toMatchObject({ amountCents: before.amountCents, paidBy: before.paidBy, createdBy: before.createdBy,
      itemId: before.itemId, revision: before.revision! + 1 });
    expect(before.shares.every((share) => change.shares[share.memberId] <= share.shareCents)).toBe(true);
  }
  expect(changes[0].shares[guest.id]).toBe(200);
  expect(changes[1].shares[guest.id]).toBe(0);
  expect(await writeSupabaseExpenseEnrollment(guest.client, request(guest.id, [changes[0]])))
    .toMatchObject({ ok: false, error: { code: "conflict" } });
  const duplicate = { ...changes[0], revision: lodgeAfter.revision! };
  expect(await writeSupabaseExpenseEnrollment(guest.client, request(guest.id, [duplicate])))
    .toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(await writeSupabaseExpenseEnrollment(b.client, request(b.id, [make(lodgeAfter, guest.id, true)], guest.id)))
    .toMatchObject({ ok: false, error: { code: "forbidden" } });
  const undo = request(a.id, [make(lodgeAfter, guest.id, true)], guest.id);
  expect(await writeSupabaseExpenseEnrollment(a.client, undo)).toEqual({ ok: true, data: 1 });
  expect(await writeSupabaseExpenseEnrollment(a.client, undo)).toEqual({ ok: true, data: 1 });
  expect(await writeSupabaseExpenseEnrollment(owner.client, request(owner.id, [make(await find(penny), guest.id, true)], guest.id)))
    .toEqual({ ok: true, data: 1 });

  const events = data(await a.client.from("activity").select("actor_id,action,expense_split")
    .eq("trip_id", tripId).eq("ref_id", lodging).in("action", ["expense.enrolled", "expense.unenrolled"]).order("id"));
  expect(events).toHaveLength(2);
  expect(events[0]).toMatchObject({ actor_id: guest.id, expense_split: { payer: a.id, member: guest.id, revision: 2,
    before: shareMap(lodgeBefore.shares), after: changes[0].shares } });
  expect(events[1]).toMatchObject({ actor_id: a.id, expense_split: { member: guest.id, revision: 3 } });
  expect(await read.listSettlements(tripId)).toEqual(history);
  expect(await read.listItems(tripId)).toEqual(itinerary);

  const afterUndo = await find(lodging);
  const edit = owner.client.rpc("update_expense", {
    p_trip_id: tripId, p_actor_id: owner.id, p_request_id: randomUUID(), p_expense_id: lodging, p_revision: afterUndo.revision!,
    p_title: "Revised", p_amount_cents: 1001, p_paid_by: a.id, p_member_ids: [owner.id, a.id, b.id, c.id],
  });
  const other = await newUser("Other joiner");
  data(await other.client.rpc("join_trip", { p_invite_code: invite }));
  const race = await Promise.all([edit, writeSupabaseExpenseEnrollment(guest.client, request(guest.id, [make(afterUndo, guest.id)])), writeSupabaseExpenseEnrollment(other.client, request(other.id, [make(afterUndo, other.id)]))]);
  expect(race.filter((result) => "ok" in result ? result.ok : !result.error)).toHaveLength(1);
  expect((await find(lodging)).revision).toBe(afterUndo.revision! + 1);

  const member = await newUser("Departing guest");
  data(await member.client.rpc("join_trip", { p_invite_code: invite }));
  const departureExpenseId = await expense("Departure", 333);
  const beforeDeparture = await find(departureExpenseId);
  const departureRequest = request(member.id, [make(beforeDeparture, member.id)]);
  const [outcome, leave] = await Promise.all([
    writeSupabaseExpenseEnrollment(member.client, departureRequest),
    member.client.rpc("write_trip_membership", {
      p_trip_id: tripId, p_actor_id: member.id, p_request_id: randomUUID(), p_revision: 1,
    }),
  ]);
  expect(leave.error).toBeNull();
  const afterDeparture = await find(departureExpenseId);
  expect(afterDeparture.shares.some((share) => share.memberId === member.id)).toBe(outcome.ok);
  if (outcome.ok) {
    expect(await writeSupabaseExpenseEnrollment(member.client, departureRequest)).toEqual({ ok: true, data: 1 });
    expect(await writeSupabaseExpenseEnrollment(owner.client, request(owner.id, [make(afterDeparture, member.id, true)], member.id)))
      .toMatchObject({ ok: false, error: { code: "forbidden" } });
  }
  expect(await writeSupabaseExpenseEnrollment(member.client, request(member.id, [make(await find(penny), member.id)])))
    .toMatchObject({ ok: false, error: { code: "forbidden" } });
  expect((await changeMembership(a.client, tripId)).error).toBeNull();
  const locked = await find(penny);
  expect(await writeSupabaseExpenseEnrollment(other.client, request(other.id, [make(locked, other.id)])))
    .toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(await find(penny)).toEqual(locked);
}, 45_000);

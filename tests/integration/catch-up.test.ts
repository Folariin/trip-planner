import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { activityGroups, appliesToItem, hasCatchUpContent, planCatchUp } from "@/lib/catchUp";
import { changeMembership, anonymousVisitor, newUser } from "./local-stack";

it("keeps the ledger unchanged across late join, departure and rejoin", async () => {
  const organizer = await newUser("Catch-up payer");
  const guest = await newUser("Returning traveler");
  const outsider = await newUser("Unrelated");
  const tripId = randomUUID();
  expect((await organizer.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Late join", p_currency: "CAD" })).error).toBeNull();
  const read = tripReads(organizer.client);
  expect(hasCatchUpContent(await read.listItems(tripId), await read.listExpenses(tripId))).toBe(false);
  const code = await organizer.client.rpc("get_trip_invite_code", { p_trip_id: tripId });
  expect(code.error).toBeNull();
  const item = await organizer.client.rpc("write_itinerary_item", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: organizer.id, p_request_id: randomUUID(),
    p_item: { title: "Camp", type: "stay", status: "booked", estimatedCents: 1001 },
  });
  expect(item.error).toBeNull();
  const expense = await organizer.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_item_id: item.data!, p_actor_id: organizer.id, p_request_id: randomUUID(),
    p_title: "Booking", p_amount_cents: 1001, p_paid_by: organizer.id, p_member_ids: [organizer.id],
  });
  expect(expense.error).toBeNull();
  const baseline = await read.listExpenses(tripId);
  expect((await guest.client.rpc("join_trip", { p_invite_code: code.data! })).error).toBeNull();

  const guestReads = tripReads(guest.client);
  const getActive = async () => new Set((await guestReads.getTrip(tripId))!.members
    .filter((member) => member.status === "active").map((member) => member.id));
  const items = await guestReads.listItems(tripId);
  const expenses = await guestReads.listExpenses(tripId);
  expect(expenses).toEqual(baseline);
  expect(hasCatchUpContent([], expenses)).toBe(true);
  expect(activityGroups(items, await getActive(), guest.id).booked[0].mine).toBe(500);
  expect(appliesToItem(items[0], await getActive(), guest.id, expenses)).toBe(true);
  expect(planCatchUp(expenses, guest.id, await getActive())[0]).toMatchObject({ kind: "joinable", myShareCents: 500 });
  expect((await guest.client.rpc("join_expense", { p_expense_id: expense.data! })).error?.code).toBe("42501");

  const existing = await organizer.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_item_id: item.data!, p_actor_id: organizer.id, p_request_id: randomUUID(),
    p_title: "Existing commitment", p_amount_cents: 325, p_paid_by: organizer.id, p_member_ids: [guest.id],
  });
  expect(existing.error).toBeNull();
  expect((await changeMembership(guest.client, tripId)).error).toBeNull();
  const historical = await guestReads.listExpenses(tripId);
  const active = await getActive();
  expect(planCatchUp(historical, guest.id, active)).toEqual(expect.arrayContaining([
    { kind: "existing", expenseId: existing.data, myShareCents: 325 },
    { kind: "unavailable", expenseId: expense.data, reason: "former-viewer" },
  ]));
  expect(appliesToItem(items[0], active, guest.id, historical)).toBe(true);
  expect((await guest.client.rpc("join_trip", { p_invite_code: code.data! })).error).toBeNull();
  expect(await guestReads.listExpenses(tripId)).toEqual(historical);

  for (const client of [outsider.client, anonymousVisitor()]) {
    expect(await tripReads(client).getTrip(tripId)).toBeNull();
    expect(await tripReads(client).listExpenses(tripId)).toEqual([]);
  }
});

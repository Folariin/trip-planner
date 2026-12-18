import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { changeMembership, newUser, seedSettlement } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("retains the penny after enrollment, removal, departure and exact metadata retries", async () => {
  const payer = await newUser("Older organizer and payer");
  const recorder = await newUser("Recorder");
  const guest = await newUser("Guest");
  const trip = randomUUID();
  data(await payer.client.rpc("create_trip", { p_trip_id: trip, p_name: "Remainders", p_currency: "CAD" }));
  const code = data(await payer.client.rpc("get_trip_invite_code", { p_trip_id: trip }));
  for (const user of [recorder, guest]) data(await user.client.rpc("join_trip", { p_invite_code: code }));

  const id = data(await recorder.client.rpc("create_expense", {
    p_trip_id: trip, p_actor_id: recorder.id, p_request_id: randomUUID(), p_title: "One cent",
    p_amount_cents: 1, p_paid_by: payer.id, p_member_ids: [recorder.id, guest.id], p_expected_currency: "CAD",
  }));
  const read = tripReads(payer.client);
  const cost = async () => (await read.listExpenses(trip))[0];
  const shares = () => cost().then((expense) => Object.fromEntries(expense.shares.map(({ memberId, shareCents }) => [memberId, shareCents])));
  const initial = { [recorder.id]: 1, [guest.id]: 0, [payer.id]: 0 };
  const enrollment = {
    p_trip_id: trip, p_actor_id: payer.id, p_request_id: randomUUID(),
    p_changes: [{ expenseId: id, revision: 1, shares: initial }],
  };
  data(await payer.client.rpc("write_expense_enrollment", enrollment));
  expect(await shares()).toEqual(initial);
  await seedSettlement(trip, guest.id, payer.id, 1, false);
  await seedSettlement(trip, recorder.id, payer.id, 1, true);
  const settlements = await read.listSettlements(trip);
  const edit = {
    p_trip_id: trip, p_actor_id: recorder.id, p_request_id: randomUUID(), p_expense_id: id, p_revision: 2,
    p_title: "Corrected description", p_amount_cents: 1, p_paid_by: payer.id, p_member_ids: [payer.id, guest.id, recorder.id],
  };
  expect((await recorder.client.rpc("update_expense", { ...edit, p_member_ids: [payer.id, recorder.id] })).error?.code).toBe("PT403");
  expect((await recorder.client.rpc("update_expense", {
    ...edit, p_custom_shares: Object.keys(initial).map((user_id) => ({ user_id, share_cents: user_id === payer.id ? 1 : 0 })),
  })).error?.code).toBe("PT403");
  expect((await guest.client.rpc("update_expense", { ...edit, p_actor_id: guest.id })).error?.code).toBe("42501");
  await recorder.client.rpc("update_expense", edit).then(() => undefined);
  expect(data(await recorder.client.rpc("update_expense", edit))).toBe(id);
  expect(await shares()).toEqual(initial);
  expect((await recorder.client.rpc("update_expense", { ...edit, p_request_id: randomUUID() })).error?.code).toBe("PT409");

  const remaining = { [recorder.id]: 1, [payer.id]: 0 };
  data(await payer.client.rpc("write_expense_enrollment", {
    ...enrollment, p_remove_user: guest.id, p_request_id: randomUUID(),
    p_changes: [{ expenseId: id, revision: 3, shares: remaining }],
  }));
  expect(data(await recorder.client.rpc("update_expense", {
    ...edit, p_revision: 4, p_request_id: randomUUID(), p_member_ids: [payer.id, recorder.id],
  }))).toBe(id);
  expect(await shares()).toEqual(remaining);

  // The cost can still be renamed after a share holder leaves, even for an existing equal split.
  expect((await changeMembership(recorder.client, trip)).error).toBeNull();
  expect(data(await payer.client.rpc("update_expense", {
    ...edit, p_actor_id: payer.id, p_revision: 5, p_request_id: randomUUID(), p_member_ids: [payer.id, recorder.id],
  }))).toBe(id);
  expect(await shares()).toEqual(remaining);
  expect(await read.listSettlements(trip)).toEqual(settlements);
});

it("rejects stale or missing currency on new amounts but honors committed legacy retries", async () => {
  const host = await newUser("Currency organizer");
  const trip = randomUUID();
  data(await host.client.rpc("create_trip", { p_trip_id: trip, p_name: "Amount denomination", p_currency: "EUR" }));
  const identity = { p_trip_id: trip, p_actor_id: host.id };
  const cost = { ...identity, p_request_id: randomUUID(), p_title: "Cost", p_amount_cents: 99,
    p_paid_by: host.id, p_member_ids: [host.id] };
  const estimate = { ...identity, p_request_id: randomUUID(), p_item: { title: "Plan", type: "activity", estimatedCents: 0 } };
  expect(data(await host.client.rpc("update_trip", {
    ...identity, p_request_id: randomUUID(), p_revision: 1, p_name: "Amount denomination", p_currency: "CAD",
  }))).toBe(2);
  for (const p_expected_currency of ["EUR", undefined]) {
    expect((await host.client.rpc("create_expense", { ...cost, p_expected_currency })).error?.code).toBe("PT422");
    expect((await host.client.rpc("write_itinerary_item", { ...estimate, p_expected_currency })).error?.code).toBe("PT422");
  }
  const expenseId = data(await host.client.rpc("create_expense", { ...cost, p_expected_currency: "CAD" }));
  const itemId = data(await host.client.rpc("write_itinerary_item", { ...estimate, p_expected_currency: "CAD" }));
  expect(data(await host.client.rpc("create_expense", cost))).toBe(expenseId);
  expect(data(await host.client.rpc("write_itinerary_item", estimate))).toBe(itemId);
  expect((await host.client.rpc("write_itinerary_item", {
    ...estimate, p_item: { ...estimate.p_item, estimatedCents: 2 },
  })).error?.code).toBe("PT409");
});

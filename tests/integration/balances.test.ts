import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { summarizeBalances } from "@/lib/balances";
import { changeMembership, anonymousVisitor, newUser, seedSettlement } from "./local-stack";

it("reads the confirmed ledger for active and former members under the existing RLS", async () => {
  const payer = await newUser("Ledger payer");
  const former = await newUser("Former traveler");
  const outsider = await newUser("Unrelated");
  const tripId = randomUUID();
  expect((await payer.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Ledger", p_currency: "CAD" })).error).toBeNull();
  const invite = await payer.client.rpc("get_trip_invite_code", { p_trip_id: tripId });
  expect(invite.error).toBeNull();
  expect((await former.client.rpc("join_trip", { p_invite_code: invite.data! })).error).toBeNull();
  const base = {
    p_trip_id: tripId, p_actor_id: payer.id, p_expected_currency: "CAD", p_title: "Tickets", p_paid_by: payer.id,
    p_member_ids: [payer.id, former.id],
  };
  expect((await payer.client.rpc("create_expense", {
    ...base, p_request_id: randomUUID(), p_amount_cents: 1001,
  })).error).toBeNull();
  expect((await payer.client.rpc("create_expense", {
    ...base, p_request_id: randomUUID(), p_amount_cents: 225,
    p_custom_shares: [{ user_id: payer.id, share_cents: 0 }, { user_id: former.id, share_cents: 225 }],
  })).error).toBeNull();
  await seedSettlement(tripId, former.id, payer.id, 200, true);
  await seedSettlement(tripId, former.id, payer.id, 150, false);
  expect((await changeMembership(former.client, tripId)).error).toBeNull();

  for (const { client } of [payer]) {
    const reads = tripReads(client);
    const [trip, expenses, settlements] = await Promise.all([
      reads.getTrip(tripId), reads.listExpenses(tripId), reads.listSettlements(tripId),
    ]);
    expect(trip?.members.find((member) => member.id === former.id)?.status).toBe("left");
    const summary = summarizeBalances(trip!.members.map((member) => member.id), expenses, settlements);
    expect(summary.balances).toEqual(expect.arrayContaining([
      { memberId: payer.id, paidCents: 1226, shareCents: 501, netCents: 525 },
      { memberId: former.id, paidCents: 0, shareCents: 725, netCents: -525 },
    ]));
    expect(summary.payments).toEqual([{ from: former.id, to: payer.id, amountCents: 375 }]);
    expect(summary.pending).toHaveLength(1);
    const scoped = await tripReads(former.client).getFormerTrip(tripId);
    expect(scoped).toMatchObject({ netCents: -525, shareCents: 725, paidCents: 0,
      offer: { to: payer.id, amountCents: 375 } });
    expect(await tripReads(former.client).listExpenses(tripId)).toEqual([]);
  }
  for (const client of [outsider.client, anonymousVisitor()]) {
    const reads = tripReads(client);
    expect(await reads.getTrip(tripId)).toBeNull();
    expect(await reads.listExpenses(tripId)).toEqual([]);
    expect(await reads.listSettlements(tripId)).toEqual([]);
  }
});

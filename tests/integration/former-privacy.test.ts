import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { anonymousVisitor, changeMembership, newUser } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("isolates former reads while preserving attributed costs, later corrections and party-only payments", async () => {
  const owner = await newUser("Payer");
  const member = await newUser("Departing member");
  const other = await newUser("Other member");
  const later = await newUser("Future member");
  const trip = randomUUID();
  data(await owner.client.rpc("create_trip", { p_trip_id: trip, p_name: "Departure label", p_currency: "CAD" }));
  const invite = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: trip }));
  for (const viewer of [member, other]) data(await viewer.client.rpc("join_trip", { p_invite_code: invite }));
  const expense = (title: string, participant: string, p_paid_by = owner.id) => owner.client.rpc("create_expense", {
    p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_title: title, p_amount_cents: 101,
    p_paid_by, p_member_ids: [participant], p_expected_currency: "CAD",
  }).then(data);
  const relevant = await expense("Related cost", member.id);
  await expense("Cost paid by former member", owner.id, member.id);
  await expense("Unrelated obligation", other.id);
  const pay = (user: typeof member, to: string, amount: number) => ({
    p_trip_id: trip, p_actor_id: user.id, p_request_id: randomUUID(),
    p_operation: "record", p_to_user: to, p_amount_cents: amount,
  });
  const unrelated = data(await other.client.rpc("write_settlement", pay(other, owner.id, 5)));
  expect((await changeMembership(member.client, trip)).error).toBeNull();
  const viewer = tripReads(member.client);
  expect(await viewer.getTrip(trip)).toBeNull();
  expect(await viewer.listExpenses(trip)).toEqual([]);
  expect(await viewer.listItems(trip)).toEqual([]);
  expect(await viewer.getFormerTrip(trip)).toMatchObject({
    name: "Departure label", paidCents: 101, shareCents: 101, netCents: 0,
    costs: expect.arrayContaining([
      expect.objectContaining({ title: "Related cost", paidCents: null, shareCents: 101, payerName: "Payer" }),
      expect.objectContaining({ title: "Cost paid by former member", paidCents: 101, shareCents: null }),
    ]),
  });
  expect((await viewer.getFormerTrip(trip))?.costs).toHaveLength(2);
  expect(await viewer.listSettlements(trip)).toEqual([]);
  expect(data(await member.client.from("settlements").select("id").eq("id", unrelated))).toEqual([]);
  expect((await anonymousVisitor().rpc("get_former_trip", { p_trip_id: trip })).error?.code).toBe("42501");
  expect(await tripReads(later.client).getFormerTrip(trip)).toBeNull();

  data(await later.client.rpc("join_trip", { p_invite_code: invite }));
  await expense("Future unrelated expense", later.id);
  data(await owner.client.rpc("write_itinerary_item", {
    p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(),
    p_item: { title: "Future plan", notes: "Hidden", type: "stay" },
  }));
  const [roster, profiles, plan, activity] = await Promise.all([
    member.client.from("trip_members").select("user_id,trips(name)").eq("trip_id", trip),
    member.client.from("profiles").select("id").eq("id", later.id),
    member.client.from("itinerary_items").select("title,notes").eq("trip_id", trip),
    member.client.from("activity").select("id,summary").eq("trip_id", trip),
  ]);
  expect(data(roster)).toEqual([{ user_id: member.id, trips: null }]);
  for (const result of [profiles, plan, activity]) expect(result).toMatchObject({ data: [], error: null });
  expect((await viewer.getFormerTrip(trip))?.changes).toEqual([]);

  data(await owner.client.rpc("update_expense", {
    p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(), p_expense_id: relevant, p_revision: 1,
    p_title: "Related correction", p_amount_cents: 101, p_paid_by: owner.id, p_member_ids: [member.id],
  }));
  expect(await viewer.getFormerTrip(trip)).toMatchObject({
    netCents: 0, changes: [expect.objectContaining({ title: "Related cost", shareCents: 101, removed: false })],
  });
  data(await owner.client.rpc("delete_expense", {
    p_trip_id: trip, p_actor_id: owner.id, p_expense_id: relevant, p_request_id: randomUUID(), p_revision: 2,
    p_confirm_former_balances: true,
  }));
  expect(await viewer.getFormerTrip(trip)).toMatchObject({
    netCents: 101, shareCents: 0, changes: [expect.objectContaining({ removed: true }), expect.anything()],
  });
  const payment = data(await later.client.rpc("write_settlement", pay(later, member.id, 1)));
  const confirmation = {
    p_trip_id: trip, p_actor_id: member.id, p_request_id: randomUUID(), p_operation: "confirm", p_settlement_id: payment,
  };
  expect((await viewer.listSettlements(trip))[0]).toMatchObject({ id: payment, confirmedAt: null });
  expect(data(await member.client.rpc("write_settlement", confirmation))).toBe(payment);
  expect(data(await member.client.rpc("write_settlement", confirmation))).toBe(payment);
  expect(await viewer.getFormerTrip(trip)).toMatchObject({ netCents: 100 });
  expect(await viewer.getFormerPaymentNames(trip)).toEqual({ [later.id]: "Future member" });

  expect((await changeMembership(other.client, trip)).error).toBeNull();
  expect((await viewer.listSettlements(trip)).map(({ id }) => id)).toEqual([payment]);
  data(await member.client.rpc("join_trip", { p_invite_code: invite }));
  expect(await viewer.getFormerTrip(trip)).toBeNull();
  expect((await viewer.getTrip(trip))?.members.find(({ id }) => id === member.id)).toMatchObject({ status: "active", role: "member" });
  expect(await viewer.listItems(trip)).toHaveLength(1);
});

import { moneyFixture } from "./money-fixtures";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { computeBudget } from "@/lib/budget";
import { anonymousVisitor, newUser } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("serializes participation, preserves Everyone and Nobody, and leaves paid shares alone", async () => {
  const organizer = await newUser("Organizer");
  const creator = await newUser("Creator");
  const member = await newUser("Member");
  const outsider = await newUser("Outsider");
  const tripId = randomUUID();
  data(await organizer.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Weekend", p_currency: "CAD" }));
  const code = data(await organizer.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  for (const user of [creator, member]) data(await user.client.rpc("join_trip", { p_invite_code: code }));
  const itemId = data(await creator.client.rpc("write_itinerary_item", {
    p_trip_id: tripId, p_actor_id: creator.id, p_request_id: randomUUID(),
    p_item: { title: "Hike", type: "activity", status: "planned", estimatedCents: 1001 },
  }));
  const set = (actor: typeof creator, p_taking_part: boolean, p_user_id?: string) =>
    actor.client.rpc("set_item_participation", { p_item_id: itemId, p_user_id, p_expected_user: actor.id, p_taking_part });
  const reads = tripReads(organizer.client);
  expect((await reads.listItems(tripId))[0]).toMatchObject({ everyoneParticipates: true, participantIds: [] });

  const switched = await organizer.client.rpc("set_item_participation", {
    p_item_id: itemId, p_expected_user: creator.id, p_user_id: member.id, p_taking_part: false,
  });
  expect(switched.error?.code).toBe("PT409");
  expect((await reads.listItems(tripId))[0]).toMatchObject({ everyoneParticipates: true, participantIds: [] });
  const denied = await set(member, false, creator.id);
  expect(denied.error?.code).toBe("42501");
  expect((await set(member, true)).error?.code).toBe("42501");
  for (const reply of await Promise.all([set(creator, false, creator.id), set(member, false, member.id)])) {
    expect(data(reply)).toBe(true);
  }
  let items = await reads.listItems(tripId);
  expect(items[0]).toMatchObject({ everyoneParticipates: false, participantIds: [organizer.id] });
  const active = [organizer.id, creator.id, member.id];
  expect(computeBudget(organizer.id, active, items, []).myEstimateCents).toBe(1001);
  data(await set(organizer, false, organizer.id));
  items = await reads.listItems(tripId);
  expect(items[0]).toMatchObject({ everyoneParticipates: false, participantIds: [] });
  expect(computeBudget(organizer.id, active, items, [])).toMatchObject({
    estimatedTotalCents: 1001, unallocatedEstimateCents: 1001, myEstimateCents: 0,
  });

  data(await set(creator, true, member.id));
  expect((await reads.listItems(tripId))[0].participantIds).toEqual([member.id]);
  data(await set(organizer, true));
  expect((await reads.listItems(tripId))[0]).toMatchObject({ everyoneParticipates: true, participantIds: [] });
  const expense = data(await moneyFixture(organizer.client, "create_expense", {
    p_trip_id: tripId, p_item_id: itemId, p_title: "Trail fee", p_amount_cents: 1001, p_paid_by: organizer.id,
    p_shares: [{ user_id: creator.id, share_cents: 500 }, { user_id: organizer.id, share_cents: 501 }],
  }));
  data(await set(creator, false, creator.id));
  expect((await creator.client.rpc("leave_trip", { p_trip_id: tripId })).error).toBeNull();
  const before = (await reads.listItems(tripId))[0];
  expect((await set(creator, false, member.id)).error?.code).toBe("42501");
  expect((await creator.client.from("item_participants").delete().eq("item_id", itemId)).error?.code).toBe("42501");
  expect((await set(outsider, true, outsider.id)).error?.code).toBe("42501");
  expect((await anonymousVisitor().rpc("set_item_participation", {
    p_item_id: itemId, p_user_id: member.id, p_expected_user: member.id, p_taking_part: false,
  })).error?.code).toBe("42501");
  expect(data(await outsider.client.from("itinerary_items").select("participant_ids").eq("id", itemId))).toEqual([]);
  expect((await reads.listItems(tripId))[0]).toEqual(before);
  const costs = await reads.listExpenses(tripId);
  expect(costs[0]).toMatchObject({ id: expense, shares: expect.arrayContaining([{ memberId: creator.id, shareCents: 500 }]) });
  expect(computeBudget(creator.id, [organizer.id, member.id], [before], costs).mySpentShareCents).toBe(500);

  // Rejoin and a targeted add can finish in either order. An add before rejoin
  // must be denied; an add after rejoin applies to the newly active member.
  const [rejoin, add] = await Promise.all([
    creator.client.rpc("join_trip", { p_invite_code: code }),
    set(organizer, true, creator.id),
  ]);
  expect(data(rejoin)).toBe(tripId);
  if (add.error) expect(add.error.code).toBe("42501");
  expect((await reads.listItems(tripId))[0].participantIds.includes(creator.id)).toBe(add.error === null);

  // Adding a member concurrently with their departure can never leave them
  // on the roster once leave_trip has finished.
  const [concurrentAdd, leave] = await Promise.all([
    set(organizer, true, creator.id), creator.client.rpc("leave_trip", { p_trip_id: tripId }),
  ]);
  if (concurrentAdd.error) expect(concurrentAdd.error.code).toBe("42501");
  expect(leave.error).toBeNull();
  expect((await reads.listItems(tripId))[0].participantIds).not.toContain(creator.id);
  expect(await reads.listExpenses(tripId)).toEqual(costs);
});

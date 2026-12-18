import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { writeSupabaseExpense } from "@/lib/api/sources/expense-writes";
import { computeBudget } from "@/lib/budget";
import { changeMembership, anonymousVisitor, localStack, newUser } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("records equal costs once, preserves shares, and orders writes against departure", async () => {
  const owner = await newUser("Expense owner");
  const guest = await newUser("Expense guest");
  const outsider = await newUser("Expense outsider");
  const tripId = randomUUID();
  const otherTrip = randomUUID();
  data(await owner.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Expenses", p_currency: "CAD" }));
  data(await outsider.client.rpc("create_trip", { p_trip_id: otherTrip, p_name: "Unrelated", p_currency: "USD" }));
  const invite = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  data(await guest.client.rpc("join_trip", { p_invite_code: invite }));
  const makeItem = (actor: typeof owner, trip: string) => actor.client.rpc("write_itinerary_item", {
    p_expected_currency: trip === tripId ? "CAD" : "USD",
    p_trip_id: trip, p_actor_id: actor.id, p_request_id: randomUUID(),
    p_item: { title: "Train", type: "transport", estimatedCents: 1100, status: "planned" },
  });
  const itemId = data(await makeItem(owner, tripId));
  const otherItem = data(await makeItem(outsider, otherTrip));
  const request = { tripId, expectedCurrency: "CAD", actorId: owner.id, requestId: randomUUID(), title: "Tickets",
    amountCents: 1001, paidBy: owner.id, memberIds: [guest.id, owner.id], itemId };
  const first = await Promise.all([
    writeSupabaseExpense(owner.client, request),
    writeSupabaseExpense(owner.client, { ...request, memberIds: [...request.memberIds].reverse() }),
  ]);
  expect(first[0]).toMatchObject({ ok: true });
  expect(first[1]).toEqual(first[0]);
  await expect(writeSupabaseExpense(owner.client, { ...request, title: "Different" }))
    .resolves.toMatchObject({ ok: false, error: { code: "conflict" } });
  const reads = tripReads(owner.client);
  const costs = await reads.listExpenses(tripId);
  expect(costs).toHaveLength(1);
  expect(costs[0]).toMatchObject({ itemId, shares: expect.arrayContaining([
    { memberId: owner.id, shareCents: 501 }, { memberId: guest.id, shareCents: 500 },
  ]) });

  // Drop a successful response after Supabase commits, then recover via the normal API.
  const { url, key } = localStack();
  const { data: { session }, error: sessionError } = await owner.client.auth.getSession();
  if (sessionError || !session) throw new Error("Missing expense test session");
  const lost = { ...request, requestId: randomUUID(), title: "Lost response fixture", itemId: null };
  let discarded = false;
  const unreliable = createClient<Database>(url, key, {
    accessToken: async () => session.access_token,
    global: { fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (String(input).endsWith("/rpc/create_expense") && response.ok) {
        discarded = true;
        throw new TypeError("Fixture dropped a successful response");
      }
      return response;
    } },
  });
  await expect(writeSupabaseExpense(unreliable, lost)).rejects.toThrow("outcome is unknown");
  expect(discarded).toBe(true);
  const committed = (await reads.listExpenses(tripId)).find((cost) => cost.title === lost.title);
  expect(committed).toBeDefined();
  await expect(writeSupabaseExpense(owner.client, lost)).resolves.toEqual({ ok: true, data: { id: committed!.id } });
  const beforeFailures = await reads.listExpenses(tripId);
  expect(beforeFailures).toHaveLength(2);
  for (const person of [owner, guest]) {
    expect((await person.client.rpc("set_item_participation", {
      p_item_id: itemId, p_expected_user: person.id, p_user_id: person.id, p_taking_part: false,
    })).error).toBeNull();
  }
  const items = await reads.listItems(tripId);
  expect(items[0]).toMatchObject({ everyoneParticipates: false, participantIds: [] });
  expect(await reads.listExpenses(tripId)).toEqual(beforeFailures);
  expect(computeBudget(owner.id, [owner.id, guest.id], items, costs)).toMatchObject({
    estimatedTotalCents: 1001, spentCents: 1001, myEstimateCents: 501,
  });

  const args = { p_trip_id: tripId, p_expected_currency: "CAD", p_actor_id: owner.id, p_request_id: randomUUID(),
    p_title: "Parking", p_amount_cents: 99, p_paid_by: owner.id, p_member_ids: [guest.id] };
  for (const invalid of [
    { p_amount_cents: 0 }, { p_amount_cents: 100_000_000 }, { p_member_ids: [] },
    { p_member_ids: [guest.id, guest.id] }, { p_member_ids: [outsider.id] }, { p_paid_by: outsider.id },
    { p_title: "\u00a0\u0085" }, { p_title: "\u200b\u200d\u2060" },
    { p_title: "\ufe0f\u3164\u2800" }, { p_title: "a".repeat(121) },
  ]) {
    expect((await owner.client.rpc("create_expense", { ...args, ...invalid })).error?.code).toBe("22023");
  }
  expect((await owner.client.rpc("create_expense", { ...args, p_item_id: otherItem })).error?.code).toBe("PT404");
  expect((await guest.client.rpc("create_expense", args)).error?.code).toBe("42501");
  expect((await outsider.client.rpc("create_expense", { ...args, p_actor_id: outsider.id })).error?.code).toBe("42501");
  expect((await anonymousVisitor().rpc("create_expense", args)).error?.code).toBe("42501");
  expect(await reads.listExpenses(tripId)).toEqual(beforeFailures);

  // Reuse the failed request ID. A rejected write left neither receipt nor expense.
  const standalone = data(await owner.client.rpc("create_expense", args));
  expect((await reads.listExpenses(tripId)).find((cost) => cost.id === standalone)).toMatchObject({
    itemId: null, paidBy: owner.id, shares: [{ memberId: guest.id, shareCents: 99 }],
  });
  for (const client of [owner.client, guest.client, anonymousVisitor()]) {
    const replies = await Promise.all([
      client.rpc("record_settlement", { p_trip_id: tripId, p_to_user: guest.id, p_amount_cents: 1 }),
      client.rpc("confirm_settlement", { p_settlement_id: randomUUID() }),
      client.rpc("cancel_settlement", { p_settlement_id: randomUUID() }),
    ]);
    for (const reply of replies) expect(reply.error?.code).toBe("42501");
  }
  const [parallel, departure] = await Promise.all([
    owner.client.rpc("create_expense", { ...args, p_request_id: randomUUID(), p_title: "Gas" }),
    changeMembership(guest.client, tripId),
  ]);
  expect(departure.error).toBeNull();
  if (parallel.error) expect(parallel.error.code).toBe("22023");
  const finalCosts = await reads.listExpenses(tripId);
  expect(finalCosts).toHaveLength(parallel.error ? 3 : 4);
  expect(finalCosts.find((cost) => cost.id === costs[0].id)).toEqual(costs[0]);
  expect((await guest.client.rpc("create_expense", {
    ...args, p_actor_id: guest.id, p_request_id: randomUUID(),
  })).error?.code).toBe("42501");
  expect(data(await owner.client.rpc("create_expense", args))).toBe(standalone);
  const activity = await owner.client.from("activity").select("id", { count: "exact", head: true })
    .eq("trip_id", tripId).eq("action", "expense.created");
  expect(activity.error).toBeNull();
  expect(activity.count).toBe(finalCosts.length);
});

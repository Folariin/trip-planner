import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { writeSupabaseExpense } from "@/lib/api/sources/expense-writes";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { computeBudget } from "@/lib/budget";
import type { Database } from "@/lib/supabase/database.types";
import { changeMembership, anonymousVisitor, localStack, newUser, seedSettlement } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("corrects and deletes custom expenses transactionally without touching recorded settlements", async () => {
  const organizer = await newUser("Organizer");
  const recorder = await newUser("Recorder");
  const payer = await newUser("Payer");
  const ordinary = await newUser("Ordinary");
  const tripId = randomUUID();
  const otherTrip = randomUUID();
  for (const [actor, id] of [[organizer, tripId], [ordinary, otherTrip]] as const) {
    data(await actor.client.rpc("create_trip", { p_trip_id: id, p_name: "Custom expenses", p_currency: "CAD" }));
  }
  const invite = data(await organizer.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  for (const member of [recorder, payer, ordinary]) data(await member.client.rpc("join_trip", { p_invite_code: invite }));
  const itemId = data(await organizer.client.rpc("write_itinerary_item", {
    p_expected_currency: "CAD",
    p_actor_id: organizer.id, p_trip_id: tripId, p_request_id: randomUUID(),
    p_item: { title: "Room", type: "stay", status: "booked", estimatedCents: 2000 },
  }));
  const members = [recorder.id, payer.id, organizer.id];
  const custom = (cents: number[]) => members.map((user_id, index) => ({ user_id, share_cents: cents[index] }));
  const start = {
    p_expected_currency: "CAD", p_trip_id: tripId, p_actor_id: recorder.id, p_request_id: randomUUID(), p_title: "Room receipt",
    p_amount_cents: 1001, p_paid_by: payer.id, p_member_ids: members, p_item_id: itemId,
    p_custom_shares: custom([0, 201, 800]),
  };
  const create = (args: Database["public"]["Functions"]["create_expense"]["Args"] = start) => recorder.client.rpc("create_expense", args);
  for (const patch of [
    { p_custom_shares: custom([-1, 201, 801]) },
    { p_custom_shares: custom([1.5, 201, 798.5]) },
    { p_custom_shares: custom([0, 201, 799]) },
    { p_custom_shares: [custom([0, 201, 800])[0], ...custom([0, 201, 800]).slice(0, 2)] },
    { p_member_ids: [recorder.id, payer.id, payer.id] },
  ]) expect((await create({ ...start, ...patch })).error?.code).toBe("22023");

  const id = data(await create());
  const payerOnly = data(await create({ ...start, p_request_id: randomUUID(), p_title: "Former payer only",
    p_member_ids: [organizer.id], p_custom_shares: [{ user_id: organizer.id, share_cents: 1001 }],
    p_item_id: undefined,
  }));
  expect(data(await create({ ...start, p_member_ids: [...members].reverse(),
    p_custom_shares: [...start.p_custom_shares].reverse() }))).toBe(id);
  expect((await create({ ...start, p_custom_shares: custom([1, 200, 800]) })).error?.code).toBe("PT409");
  const unrelated = data(await organizer.client.rpc("create_expense", {
    p_expected_currency: "CAD",
    p_trip_id: tripId, p_actor_id: organizer.id, p_request_id: randomUUID(), p_title: "Coffee",
    p_amount_cents: 100, p_paid_by: organizer.id, p_member_ids: [organizer.id],
  }));
  await seedSettlement(tripId, payer.id, organizer.id, 75, true);
  const reads = tripReads(organizer.client);
  const history = await reads.listSettlements(tripId);
  const before = await reads.listExpenses(tripId);
  const other = before.find((cost) => cost.id === unrelated);
  expect(before.find((cost) => cost.id === id)).toMatchObject({
    revision: 1, createdBy: recorder.id, paidBy: payer.id,
    shares: expect.arrayContaining([{ memberId: recorder.id, shareCents: 0 }]),
  });
  expect(computeBudget(organizer.id, members, await reads.listItems(tripId), before).estimatedTotalCents).toBe(2102);

  const edit = {
    p_trip_id: tripId, p_actor_id: recorder.id, p_request_id: randomUUID(), p_expense_id: id, p_revision: 1,
    p_title: "Corrected room", p_amount_cents: 1401, p_paid_by: payer.id, p_member_ids: members,
    p_custom_shares: custom([100, 201, 1100]),
  };
  const remove = (actorId: string, revision: number, requestId = randomUUID()) => ({
    p_trip_id: tripId, p_actor_id: actorId, p_expense_id: id, p_request_id: requestId, p_revision: revision,
  });
  expect((await ordinary.client.rpc("update_expense", { ...edit, p_actor_id: ordinary.id })).error?.code).toBe("42501");
  expect((await ordinary.client.rpc("delete_expense", remove(ordinary.id, 1))).error?.code).toBe("42501");
  expect((await ordinary.client.rpc("update_expense", { ...edit, p_actor_id: ordinary.id, p_trip_id: otherTrip })).error?.code).toBe("PT404");
  expect((await organizer.client.rpc("update_expense", edit)).error?.code).toBe("42501");
  expect((await recorder.client.rpc("update_expense", { ...edit, p_paid_by: recorder.id })).error?.code).toBe("42501");
  expect((await anonymousVisitor().rpc("delete_expense", remove(recorder.id, 1))).error?.code).toBe("42501");
  expect((await recorder.client.rpc("update_expense", { ...edit, p_custom_shares: custom([0, 201, 1]) })).error?.code).toBe("22023");
  expect(await reads.listExpenses(tripId)).toEqual(before);

  const { url, key } = localStack();
  const { data: { session } } = await recorder.client.auth.getSession();
  if (!session) throw new Error("Missing recorder session");
  const drop = createClient<Database>(url, key, {
    accessToken: async () => session.access_token,
    global: { fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (String(input).endsWith("/rpc/update_expense") && response.ok) throw new Error("Dropped committed response");
      return response;
    } },
  });
  const request = { tripId, actorId: recorder.id, requestId: edit.p_request_id, expenseId: id,
    revision: 1, operation: "update" as const, title: edit.p_title, amountCents: edit.p_amount_cents,
    paidBy: payer.id, memberIds: members, itemId: null, customShares: edit.p_custom_shares };
  await expect(writeSupabaseExpense(drop, request)).rejects.toThrow(/unknown/);
  const unavailable = createClient<Database>(url, key, {
    accessToken: async () => session.access_token,
    global: { fetch: async () => Response.json({ code: "PGRST202", message: "Missing RPC" }, { status: 404 }) },
  });
  await expect(writeSupabaseExpense(unavailable, request)).resolves.toMatchObject({
    ok: false, error: { code: "unavailable", message: "Expense changes are temporarily unavailable. Please try again later." },
  });
  for (const result of await Promise.all([
    writeSupabaseExpense(recorder.client, request), writeSupabaseExpense(recorder.client, request),
  ])) expect(result).toEqual({ ok: true, data: { id } });
  expect((await reads.listExpenses(tripId)).find((cost) => cost.id === id)?.revision).toBe(2);
  expect((await organizer.client.rpc("delete_expense", remove(organizer.id, 1))).error?.code).toBe("PT409");

  const revisions = await Promise.all([
    payer.client.rpc("update_expense", { ...edit, p_actor_id: payer.id, p_request_id: randomUUID(), p_revision: 2 }),
    organizer.client.rpc("update_expense", { ...edit, p_actor_id: organizer.id, p_request_id: randomUUID(), p_revision: 2 }),
  ]);
  expect(revisions.filter((result) => result.data === id)).toHaveLength(1);
  expect(revisions.find((result) => result.error)?.error?.code).toBe("PT409");
  const reassign = { ...edit, p_expense_id: payerOnly, p_revision: 1, p_actor_id: payer.id,
    p_request_id: randomUUID(), p_title: "Former payer only", p_paid_by: organizer.id };
  expect(data(await payer.client.rpc("update_expense", reassign))).toBe(payerOnly);
  expect(data(await organizer.client.rpc("update_expense", {
    ...reassign, p_actor_id: organizer.id, p_revision: 2, p_request_id: randomUUID(), p_paid_by: payer.id,
    p_member_ids: [organizer.id], p_custom_shares: [{ user_id: organizer.id, share_cents: 1401 }],
  }))).toBe(payerOnly);
  expect((await changeMembership(payer.client, tripId)).error).toBeNull();
  expect((await payer.client.rpc("delete_expense", remove(payer.id, 3))).error?.code).toBe("42501");
  const removePayerOnly = (actorId: string) => ({ ...remove(actorId, 3), p_expense_id: payerOnly });
  expect((await recorder.client.rpc("delete_expense", removePayerOnly(recorder.id))).error?.code).toBe("42501");
  const payerOnlyDeletion = removePayerOnly(organizer.id);
  expect((await organizer.client.rpc("delete_expense", payerOnlyDeletion)).error?.code).toBe("PT412");
  expect((await recorder.client.rpc("delete_expense", {
    ...removePayerOnly(recorder.id), p_confirm_former_balances: true,
  })).error?.code).toBe("42501");
  expect(data(await organizer.client.rpc("delete_expense", {
    ...payerOnlyDeletion, p_confirm_former_balances: true,
  }))).toBe(payerOnly);
  expect((await recorder.client.rpc("delete_expense", remove(recorder.id, 3))).error?.code).toBe("42501");
  const afterLeave = { ...edit, p_request_id: randomUUID(), p_revision: 3 };
  expect((await recorder.client.rpc("update_expense", { ...afterLeave, p_custom_shares: custom([100, 200, 1101]) })).error?.code).toBe("22023");
  expect((await recorder.client.rpc("update_expense", { ...afterLeave, p_custom_shares: undefined })).error?.code).toBe("22023");
  expect(data(await recorder.client.rpc("update_expense", afterLeave))).toBe(id);
  const corrected = await reads.listExpenses(tripId);
  expect(corrected.find((cost) => cost.id === id)).toMatchObject({ revision: 4, createdBy: recorder.id,
    paidBy: payer.id, shares: expect.arrayContaining([{ memberId: payer.id, shareCents: 201 }]) });
  expect(computeBudget(organizer.id, members, await reads.listItems(tripId), corrected).estimatedTotalCents).toBe(1501);

  const deletion = { ...remove(organizer.id, 4), p_confirm_former_balances: true };
  for (const reply of await Promise.all([
    organizer.client.rpc("delete_expense", deletion), organizer.client.rpc("delete_expense", deletion),
  ])) expect(data(reply)).toBe(id);
  expect(data(await organizer.client.rpc("delete_expense", deletion))).toBe(id);
  expect((await organizer.client.rpc("delete_expense", { ...deletion, p_revision: 3 })).error?.code).toBe("PT409");
  expect(await reads.listExpenses(tripId)).toEqual([other]);
  expect(await reads.listSettlements(tripId)).toEqual(history);
  const items = await reads.listItems(tripId);
  expect(items[0].id).toBe(itemId);
  expect(computeBudget(organizer.id, members, items, await reads.listExpenses(tripId)).estimatedTotalCents).toBe(2100);
  expect(data(await organizer.client.from("activity").select("actor_id")
    .eq("trip_id", tripId).eq("action", "expense.deleted").eq("ref_id", id))).toEqual([{ actor_id: organizer.id }]);
}, 45_000);

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { attemptItemRequest } from "@/lib/api/item-request";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { writeSupabaseItem } from "@/lib/api/sources/item-writes";
import type { ItemMutation } from "@/lib/api/item-input";
import { changeMembership, anonymousVisitor, localStack, newUser } from "./local-stack";

function requireData<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("coordinates an organizer and a member, preserves costs, and keeps former members read-only", async () => {
  const organizer = await newUser("Organizer");
  const member = await newUser("Member");
  const outsider = await newUser("Outsider");
  const tripId = randomUUID();
  requireData(await organizer.client.rpc("create_trip", {
    p_trip_id: tripId, p_name: "Porto weekend", p_currency: "EUR",
  }));
  const code = requireData(await organizer.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  requireData(await member.client.rpc("join_trip", { p_invite_code: code }));

  const create = {
    tripId, actorId: organizer.id, requestId: randomUUID(), expectedCurrency: "EUR",
    item: { title: "Train", type: "transport", status: "proposed", day: "2027-01-02",
      startTime: "09:30", url: "https://example.com/train", estimatedCents: 1025 },
  } satisfies ItemMutation;
  const replies = await Promise.all([writeSupabaseItem(organizer.client, create), writeSupabaseItem(organizer.client, create)]);
  expect(replies[0]).toEqual(replies[1]);
  if (!replies[0].ok) throw new Error(replies[0].error.message);
  const itemId = replies[0].data.id;
  const reads = tripReads(member.client);
  const item = (await reads.listItems(tripId))[0];
  expect(item).toMatchObject({ id: itemId, createdBy: organizer.id, status: "proposed", estimatedCents: 1025, revision: 1 });
  await expect(tripReads(outsider.client).listItems(tripId)).resolves.toEqual([]);
  expect((await outsider.client.from("items").update({ title: "Bypass" }).eq("id", itemId)).error?.code).toBe("42501");

  const edit = { tripId, actorId: member.id, requestId: randomUUID(), itemId, revision: 1, expectedCurrency: "EUR",
    item: { ...create.item, status: "booked", title: "Train reserved" } } satisfies ItemMutation;
  await expect(writeSupabaseItem(member.client, edit)).resolves.toEqual({ ok: true, data: { id: itemId } });
  await expect(writeSupabaseItem(organizer.client, { ...edit, actorId: organizer.id, requestId: randomUUID() }))
    .resolves.toMatchObject({ ok: false, error: { code: "conflict" } });

  const expenseId = requireData(await organizer.client.rpc("create_expense", {
    p_expected_currency: "EUR",
    p_trip_id: tripId, p_title: "Train", p_amount_cents: 3000, p_paid_by: organizer.id, p_actor_id: organizer.id, p_request_id: crypto.randomUUID(),
    p_item_id: itemId, p_member_ids: [organizer.id, member.id],
  }));
  expect((await organizer.client.rpc("set_item_participation", { p_item_id: itemId, p_user_id: organizer.id, p_expected_user: organizer.id, p_taking_part: false })).error).toBeNull();
  const remove = { tripId, actorId: member.id, requestId: randomUUID(), itemId, revision: 2, item: null } satisfies ItemMutation;
  await expect(writeSupabaseItem(member.client, { ...remove, actorId: organizer.id })).resolves.toMatchObject({ ok: false, error: { code: "forbidden" } });
  for (let retry = 0; retry < 2; retry++) {
    await expect(writeSupabaseItem(member.client, remove)).resolves.toEqual({ ok: true, data: { id: itemId } });
  }
  await expect(writeSupabaseItem(organizer.client, create)).resolves.toEqual({ ok: true, data: { id: itemId } });
  await expect(reads.listItems(tripId)).resolves.toEqual([]);
  expect(requireData(await member.client.from("item_participants").select("item_id").eq("item_id", itemId))).toEqual([]);
  expect((await reads.listExpenses(tripId))[0]).toMatchObject({ id: expenseId, itemId: null, amountCents: 3000 });
  for (const action of ["item.created", "item.updated", "item.status_changed", "item.deleted"]) {
    const query = organizer.client.from("activity").select("action").eq("trip_id", tripId).eq("action", action);
    // The organizer also changed attendance, which can log an item update when the mode changes.
    expect(requireData(await (action === "item.updated" ? query.eq("actor_id", member.id) : query))).toHaveLength(1);
  }

  const next = { ...create, requestId: randomUUID() };
  await expect(writeSupabaseItem(organizer.client, next)).resolves.toMatchObject({ ok: true });
  expect((await changeMembership(member.client, tripId)).error).toBeNull();
  await expect(reads.listItems(tripId)).resolves.toHaveLength(1);
  await expect(writeSupabaseItem(member.client, remove)).resolves.toMatchObject({ ok: false, error: { code: "forbidden" } });
  for (const user of [member, outsider]) {
    await expect(writeSupabaseItem(user.client, { ...next, actorId: user.id })).resolves.toMatchObject({ ok: false, error: { code: "forbidden" } });
  }
  const unauthenticated = anonymousVisitor();
  await expect(writeSupabaseItem(unauthenticated, next)).resolves.toMatchObject({ ok: false, error: { code: "forbidden" } });
});

it("recovers a committed create after a lost response and a rate-limited retry, then permits only one concurrent edit", async () => {
  const organizer = await newUser("Organizer");
  const tripId = randomUUID();
  requireData(await organizer.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Weekend", p_currency: "CAD" }));
  const { data: { session }, error } = await organizer.client.auth.getSession();
  if (error || !session) throw new Error(error?.message ?? "Expected a test session");
  const { url, key } = localStack();
  let attempts = 0;
  const disconnected = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      if (!String(input).endsWith("/rpc/write_itinerary_item")) return fetch(input, init);
      attempts += 1;
      if (attempts === 2) return Response.json({ message: "Rate limited" }, { status: 429 });
      const response = await fetch(input, init);
      if (attempts === 1 && response.ok) throw new Error("Lost response after commit");
      return response;
    } },
  });
  requireData(await disconnected.auth.setSession(session));
  const request = { actorId: organizer.id, tripId, requestId: randomUUID(),
    item: { title: "Hike", type: "activity", status: "proposed" } } satisfies ItemMutation;
  let saved: ItemMutation | null = null;
  const store = (value: ItemMutation | null) => { saved = value; };
  const submit = (value: ItemMutation) => writeSupabaseItem(disconnected, value);
  await expect(attemptItemRequest(request, false, submit, store)).rejects.toThrow(/outcome is unknown/);
  expect(saved).toEqual(request);
  expect((await tripReads(organizer.client).listItems(tripId))).toHaveLength(1);
  await expect(attemptItemRequest(saved!, true, submit, store))
    .resolves.toMatchObject({ ok: false, error: { code: "rate_limited" } });
  expect(saved).toEqual(request);
  const retried = await attemptItemRequest(saved!, true, submit, store);
  expect(saved).toBeNull();
  if (!retried.ok) throw new Error(retried.error.message);
  expect(await tripReads(organizer.client).listItems(tripId)).toHaveLength(1);
  const replies = await Promise.all(["Early hike", "Late hike"].map((title) => writeSupabaseItem(organizer.client, {
    ...request, itemId: retried.data.id, revision: 1, requestId: randomUUID(), item: { ...request.item, title },
  })));
  expect(replies).toContainEqual({ ok: true, data: retried.data });
  expect(replies).toContainEqual(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: "conflict" }) }));
  expect((await tripReads(organizer.client).listItems(tripId))[0].revision).toBe(2);
});

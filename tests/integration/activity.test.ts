import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { readActivityPage } from "@/lib/api/sources/activity-reads";
import type { Database } from "@/lib/supabase/database.types";
import { activityCursor } from "@/lib/tripActivity";
import { anonymousVisitor, changeMembership, localStack, newUser } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing data");
  return result.data;
}

it("pages trip events across tied timestamps and new arrivals, and retains RLS and recorded history", async () => {
  const owner = await newUser("Activity organizer");
  const guest = await newUser("Activity guest");
  const unrelated = await newUser("Outsider");
  const trip = randomUUID();
  const create = { p_trip_id: trip, p_name: "Activity trip", p_currency: "CAD" };
  data(await owner.client.rpc("create_trip", create));
  data(await owner.client.rpc("create_trip", create));
  expect((await readActivityPage(owner.client, trip)).events).toMatchObject([
    { action: "trip.created", actorId: owner.id, summary: "" },
  ]);
  const invite = data(await owner.client.rpc("get_trip_invite_code", { p_trip_id: trip }));
  data(await guest.client.rpc("join_trip", { p_invite_code: invite }));
  const mutation = {
    p_trip_id: trip, p_actor_id: owner.id, p_request_id: randomUUID(),
    p_item: { title: "Historical boat", type: "transport", status: "planned" },
  };
  const itemId = data(await owner.client.rpc("write_itinerary_item", mutation));
  expect(data(await owner.client.rpc("write_itinerary_item", mutation))).toBe(itemId);
  data(await owner.client.rpc("write_itinerary_item", {
    ...mutation, p_request_id: randomUUID(), p_item_id: itemId, p_revision: 1, p_item: null,
  }));
  expect((await owner.client.from("items").select("id").eq("id", itemId)).data).toEqual([]);
  const history = (await readActivityPage(guest.client, trip)).events;
  expect(history.filter((event) => event.referenceId === itemId).map((event) => [event.action, event.summary]))
    .toEqual([["item.deleted", "Historical boat"], ["item.created", "Historical boat"]]);

  const { url } = localStack();
  const serviceKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error("Missing local fixture credential");
  const fixture = createClient<Database>(url, serviceKey, { auth: { persistSession: false } });
  const later = Date.now() + 60_000;
  const at = new Date(later).toISOString().replace("Z", "123Z");
  const seeded = data(await fixture.from("activity").insert(Array.from({ length: 43 }, (_, index) => ({
    trip_id: trip, actor_id: owner.id, action: "legacy.unknown", summary: `Fixture ${index}`, created_at: at,
  }))).select("id"));
  const ids = seeded.map((row) => row.id).sort((a, b) => b - a).map(String);
  const first = await readActivityPage(guest.client, trip);
  expect(first.events.map((row) => row.id)).toEqual(ids.slice(0, 20));
  expect(first.older?.at).toMatch(/\.\d{6}/);

  const { data: { session } } = await guest.client.auth.getSession();
  if (!session) throw new Error("Missing activity test session");
  const capped = createClient<Database>(url, localStack().key, {
    accessToken: async () => session.access_token,
    global: { fetch: (input, init) => {
      const target = new URL(String(input));
      if (target.pathname.endsWith("/activity") && Number(target.searchParams.get("limit")) > 3) {
        target.searchParams.set("limit", "3");
      }
      return fetch(target, init);
    } },
  });
  const cappedFirst = await readActivityPage(capped, trip);
  expect(cappedFirst.events.map((row) => row.id)).toEqual(ids.slice(0, 3));
  expect(cappedFirst.older).not.toBeNull();
  expect((await readActivityPage(capped, trip, cappedFirst.older!)).events.map((row) => row.id)).toEqual(ids.slice(3, 6));

  const inserted = data(await fixture.from("activity").insert({
    trip_id: trip, actor_id: owner.id, action: "legacy.unknown", summary: "New head",
    created_at: new Date(later + 2000).toISOString(),
  }).select("id").single());
  const second = await readActivityPage(guest.client, trip, first.older!);
  expect(second.events.map((row) => row.id)).toEqual(ids.slice(20, 40));
  expect(second.latest?.id).toBe(String(inserted.id));
  const third = await readActivityPage(guest.client, trip, second.older!);
  expect(third.events.slice(0, 3).map((row) => row.id)).toEqual(ids.slice(40));
  expect(third.events.at(-1)?.action).toBe("trip.created");
  expect(third.older).toBeNull();
  expect((await readActivityPage(guest.client, trip)).events[0].id).toBe(String(inserted.id));

  expect((await changeMembership(guest.client, trip)).error).toBeNull();
  expect((await readActivityPage(guest.client, trip)).events[0].id).toBe(String(inserted.id));
  expect((await readActivityPage(unrelated.client, trip)).events).toEqual([]);
  await expect(readActivityPage(anonymousVisitor(), trip)).rejects.toThrow("Activity could not be loaded");
  for (const attempt of [
    owner.client.from("activity").insert({ trip_id: trip, action: "forged", summary: "forged" }),
    owner.client.from("activity").update({ summary: "changed" }).eq("id", inserted.id),
    owner.client.from("activity").delete().eq("id", inserted.id),
    owner.client.rpc("log", { p_trip_id: trip, p_action: "forged", p_summary: "forged" }),
  ]) expect((await attempt).error?.code).toBe("42501");
  expect((await readActivityPage(owner.client, trip)).events[0].summary).toBe("New head");
}, 45_000);

it("merges synthetic creation into the ordered timeline and can page from its exact timestamp", async () => {
  const owner = await newUser("Historical organizer");
  const trip = randomUUID();
  data(await owner.client.rpc("create_trip", { p_trip_id: trip, p_name: "Historical trip", p_currency: "CAD" }));
  const empty = await readActivityPage(owner.client, trip);
  expect(empty.events.map(({ id }) => id)).toEqual(["trip-origin"]);
  expect(empty.older).toBeNull();

  const at = empty.events[0].at;
  const key = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing local fixture credential");
  const fixture = createClient<Database>(localStack().url, key, { auth: { persistSession: false } });
  const insert = (timestamps: string[]) => fixture.from("activity").insert(timestamps.map((created_at) => ({
    trip_id: trip, actor_id: owner.id, action: "legacy.unknown", summary: "Historical record", created_at,
  }))).select("id");
  const [older] = data(await insert([new Date(Date.parse(at) - 1000).toISOString()]));
  expect((await readActivityPage(owner.client, trip)).events.map(({ id }) => id))
    .toEqual(["trip-origin", String(older.id)]);

  // All 19 ties sort before the synthetic key, which becomes the twentieth and last entry.
  const ties = data(await insert(Array<string>(19).fill(at))).map(({ id }) => id).sort((a, b) => b - a).map(String);
  const first = await readActivityPage(owner.client, trip);
  expect(first.events.map(({ id }) => id)).toEqual([...ties, "trip-origin"]);
  expect(first.older).toEqual(activityCursor(at, "0"));

  const [arrival] = data(await insert([new Date(Date.parse(at) + 1000).toISOString()]));
  const second = await readActivityPage(owner.client, trip, first.older!);
  expect(second.events.map(({ id }) => id)).toEqual([String(older.id)]);
  expect(second.latest?.id).toBe(String(arrival.id));
  expect(second.older).toBeNull();
  expect(new Set([...first.events, ...second.events].map(({ id }) => id)).size).toBe(21);

  // On a fresh walk the same origin is now the first event on page two.
  const refreshed = await readActivityPage(owner.client, trip);
  expect(refreshed.events.map(({ id }) => id)).toEqual([String(arrival.id), ...ties]);
  const next = await readActivityPage(owner.client, trip, refreshed.older!);
  expect(next.events.map(({ id }) => id)).toEqual(["trip-origin", String(older.id)]);
  expect(next.older).toBeNull();
});

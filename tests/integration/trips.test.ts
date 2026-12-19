import { randomUUID } from "node:crypto";
import { createClient, type Session } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { createSupabaseTrip } from "@/lib/api/sources/trip-writes";
import { decodeTripRequest, encodeTripRequest } from "@/lib/api/trip-request";
import { supabaseIdentity } from "@/lib/auth/supabase";
import type { Database } from "@/lib/supabase/database.types";
import { changeMembership, anonymousVisitor, localStack, newUser, seedSettlement, type TestClient } from "./local-stack";

const porto = { name: "Porto", destination: "Portugal", currency: "EUR", startDate: "2027-04-05", endDate: "2027-04-07" };

function successful<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error || data === null || data === undefined) throw new Error(error?.message ?? "Missing test data");
  return data;
}

async function sessionOf(client: TestClient): Promise<Session> {
  const result = await client.auth.getSession();
  if (result.error || !result.data.session) throw new Error("Test session unavailable");
  return result.data.session;
}

describe("real trip creation and retrieval", () => {
  it("rejects direct trip insertion even with an authenticated profile", async () => {
    const { client } = await newUser("Organizer");
    const name = "Direct insert denied";
    expect((await anonymousVisitor().from("trips").insert({ name, currency: "EUR" })).error?.code).toBe("42501");
    expect((await client.from("trips").insert({ name, currency: "EUR" })).error?.code).toBe("42501");
    await expect(tripReads(client).listMyTrips()).resolves.toEqual([]);
  });

  it("keeps a first-time creator's draft through name entry and reuses the same account", async () => {
    const client = anonymousVisitor();
    const identity = supabaseIdentity(client);
    const request = randomUUID();
    await expect(tripReads(client).listMyTrips()).resolves.toEqual([]);
    const saved = await identity.saveDisplayName("Organizer");
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error(saved.error.message);
    const userId = saved.data.id;
    await expect(createSupabaseTrip(client, porto, request)).resolves.toEqual({
      ok: true, data: { id: request },
    });

    const session = await sessionOf(client);
    const reopened = anonymousVisitor();
    successful(await reopened.auth.setSession(session));
    const reads = tripReads(reopened);
    await expect(reads.getTrip(request)).resolves.toEqual({
      ...porto, id: request, revision: 1,
      members: [{ id: userId, displayName: "Organizer", role: "organizer", status: "active", joinedAt: expect.any(String), revision: 1 }],
    });
    await expect(reads.listMyTrips()).resolves.toMatchObject([
      { ...porto, id: request, memberCount: 1, myStatus: "active", myNetCents: 0 },
    ]);
    await expect(reads.listItems(request)).resolves.toEqual([]);
    await expect(reads.listExpenses(request)).resolves.toEqual([]);
    await expect(reads.listSettlements(request)).resolves.toEqual([]);
  });

  it("rejects a missing profile and accepts a retry after the same user saves a name", async () => {
    const { client, id } = await newUser();
    const identity = supabaseIdentity(client);
    const request = randomUUID();
    await expect(createSupabaseTrip(client, porto, request))
      .resolves.toMatchObject({ ok: false, error: { code: "profile_required" } });
    await expect(identity.saveDisplayName("Returning"))
      .resolves.toMatchObject({ ok: true, data: { id } });
    await expect(createSupabaseTrip(client, porto, request))
      .resolves.toEqual({ ok: true, data: { id: request } });
  });

  it("deduplicates concurrent requests and retries after an ignored response", async () => {
    const { client, id } = await newUser("Returning");
    const otherTab = anonymousVisitor();
    successful(await otherTab.auth.setSession(await sessionOf(client)));
    const request = randomUUID();
    const args = { p_trip_id: request, p_name: porto.name, p_currency: porto.currency,
      p_destination: porto.destination, p_start_date: porto.startDate, p_end_date: porto.endDate };
    const replies = await Promise.all([client.rpc("create_trip", args), otherTab.rpc("create_trip", args)]);
    for (const reply of replies) expect(successful(reply)).toBe(request);

    const retry = await createSupabaseTrip(client, porto, request);
    expect(retry).toEqual({ ok: true, data: { id: request } });
    await expect(createSupabaseTrip(client, { ...porto, destination: "Lisbon" }, request))
      .resolves.toMatchObject({ ok: false, error: { code: "conflict" } });
    successful(await client.rpc("update_trip", {
      ...args, p_name: "Edited afterwards", p_revision: 1, p_actor_id: id, p_request_id: randomUUID(),
    }));
    await expect(createSupabaseTrip(client, porto, request))
      .resolves.toEqual({ ok: true, data: { id: request } });
    await expect(tripReads(client).getTrip(request)).resolves.toMatchObject({ name: "Edited afterwards" });
    expect(successful(await client.from("trip_members").select("trip_id, user_id, role").eq("trip_id", request)))
      .toEqual([{ trip_id: request, user_id: id, role: "organizer" }]);
    const outsider = await newUser("Outsider");
    expect((await outsider.client.rpc("create_trip", args)).error?.code).toBe("42501");
    expect((await anonymousVisitor().rpc("create_trip", args)).error?.code).toBe("42501");
    await expect(tripReads(outsider.client).getTrip(request)).resolves.toBeNull();
    await expect(tripReads(outsider.client).getTrip("malformed")).resolves.toBeNull();
    await expect(tripReads(outsider.client).listMyTrips()).resolves.toEqual([]);
    await expect(tripReads(outsider.client).listItems(request)).resolves.toEqual([]);
    await expect(tripReads(outsider.client).listExpenses(request)).resolves.toEqual([]);
    await expect(tripReads(outsider.client).listSettlements(request)).resolves.toEqual([]);
  });

  it("reads a left member's scoped finances with confirmed-only balances", async () => {
    const alex = await newUser("Alex");
    const bea = await newUser("Bea");
    const id = randomUUID();
    successful(await alex.client.rpc("create_trip", { p_trip_id: id, p_name: "Porto", p_currency: "EUR" }));
    const invite_code = successful(await alex.client.rpc("get_trip_invite_code", { p_trip_id: id }));
    successful(await bea.client.rpc("join_trip", { p_invite_code: invite_code, p_display_name: "Bea" }));
    const item = { id: successful(await alex.client.rpc("write_itinerary_item", {
      p_expected_currency: "EUR",
      p_trip_id: id, p_request_id: randomUUID(), p_actor_id: alex.id,
      p_item: { title: "Lunch", type: "food", status: "planned", estimatedCents: 0 },
    })) };
    successful(await alex.client.rpc("create_expense", {
      p_expected_currency: "EUR",
      p_trip_id: id, p_title: "Lunch", p_amount_cents: 100, p_paid_by: alex.id, p_actor_id: alex.id, p_request_id: crypto.randomUUID(), p_item_id: item.id,
      p_member_ids: [alex.id, bea.id],
    }));
    await seedSettlement(id, bea.id, alex.id, 20, true);
    await seedSettlement(id, bea.id, alex.id, 10, false);
    expect((await changeMembership(bea.client, id)).error).toBeNull();

    const reads = tripReads(bea.client);
    await expect(reads.listMyTrips()).resolves.toMatchObject([{ id, myStatus: "left", memberCount: 0, myNetCents: -30 }]);
    await expect(reads.getTrip(id)).resolves.toBeNull();
    await expect(reads.listItems(id)).resolves.toEqual([]);
    await expect(reads.listExpenses(id)).resolves.toEqual([]);
    await expect(reads.getFormerTrip(id)).resolves.toMatchObject({ netCents: -30, shareCents: 50 });
    await expect(reads.listSettlements(id)).resolves.toMatchObject([
      { amountCents: 20, confirmedAt: expect.any(String) }, { amountCents: 10, confirmedAt: null },
    ]);
  });

  it("propagates a failed read and keeps the raw database message out of the error", async () => {
    const organizer = await newUser("Organizer");
    const id = randomUUID();
    successful(await organizer.client.rpc("create_trip", { p_trip_id: id, p_name: "Porto", p_currency: "EUR" }));
    const session = await sessionOf(organizer.client);
    const { url, key } = localStack();
    const client = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => String(input).includes("/rest/v1/itinerary_items?")
        ? Promise.resolve(Response.json({ message: "private database detail" }, { status: 503 }))
        : fetch(input, init) },
    });
    successful(await client.auth.setSession(session));
    const reads = tripReads(client);
    await expect(reads.getTrip(id)).resolves.toMatchObject({ id });
    await expect(reads.listItems(id)).rejects.toThrow(/^Trip data could not be loaded$/);
  });
});

it("paginates every trip collection and calculates balances beyond a two-row API page", async () => {
  const organizer = await newUser("Organizer");
  const bea = await newUser("Bea");
  const cal = await newUser("Cal");
  const id = randomUUID();
  for (const tripId of [id, randomUUID(), randomUUID(), randomUUID(), randomUUID()]) {
    successful(await organizer.client.rpc("create_trip", { p_trip_id: tripId, p_name: "Porto", p_currency: "EUR" }));
  }
  const invite_code = successful(await organizer.client.rpc("get_trip_invite_code", { p_trip_id: id }));
  for (const [member, name] of [[bea, "Bea"], [cal, "Cal"]] as const) {
    successful(await member.client.rpc("join_trip", { p_invite_code: invite_code, p_display_name: name }));
  }
  const participants = [organizer.id, bea.id, cal.id];
  const itemIds: string[] = [];
  for (let index = 0; index < 3; index++) {
    const item = { id: successful(await organizer.client.rpc("write_itinerary_item", {
      p_expected_currency: "EUR",
      p_trip_id: id, p_request_id: randomUUID(), p_actor_id: organizer.id,
      p_item: { title: "Meal " + index, type: "food" },
    })) };
    itemIds.push(item.id);
    for (const p_taking_part of [false, true]) {
      successful(await organizer.client.rpc("set_item_participation", { p_item_id: item.id, p_user_id: organizer.id, p_expected_user: organizer.id, p_taking_part }));
    }
    successful(await organizer.client.rpc("create_expense", {
      p_expected_currency: "EUR",
      p_trip_id: id, p_title: "Meal " + index, p_amount_cents: 900, p_paid_by: organizer.id, p_actor_id: organizer.id, p_request_id: crypto.randomUUID(), p_item_id: item.id,
      p_member_ids: participants,
    }));
    await seedSettlement(id, bea.id, organizer.id, 10, index !== 2);
  }

  // Impose the same smaller limit in normal CI, while still querying real local
  // PostgREST and keeping its exact Content-Range totals and RLS decisions.
  const { url, key } = localStack();
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const target = new URL(String(input));
      if (init?.method === "GET" && target.pathname.startsWith("/rest/v1/")) {
        target.searchParams.set("limit", String(Math.min(2, Number(target.searchParams.get("limit") ?? 2))));
      }
      return fetch(target, init);
    } },
  });
  successful(await client.auth.setSession(await sessionOf(organizer.client)));
  const reads = tripReads(client);
  const summary = await reads.listMyTrips();
  expect(summary).toHaveLength(5);
  expect(summary.find((trip) => trip.id === id)).toMatchObject({ memberCount: 3, myNetCents: 1780 });
  expect((await reads.getTrip(id))?.members.map((member) => member.displayName))
    .toEqual(expect.arrayContaining(["Organizer", "Bea", "Cal"]));
  const items = await reads.listItems(id);
  expect(items.map((item) => item.id)).toEqual(expect.arrayContaining(itemIds));
  for (const item of items) expect(item.participantIds).toEqual(expect.arrayContaining(participants));
  const expenses = await reads.listExpenses(id);
  expect(expenses).toHaveLength(3);
  for (const expense of expenses) {
    expect(expense.shares).toHaveLength(3);
    expect(expense.shares.map((share) => share.shareCents)).toEqual([300, 300, 300]);
  }
  expect(await reads.listSettlements(id)).toHaveLength(3);
});

it("recovers a committed request after the response is lost and the draft is reloaded", async () => {
  const { client, id: creator } = await newUser("Organizer");
  const session = await sessionOf(client);
  const { url, key } = localStack();
  const request = { id: randomUUID(), ownerId: creator, draft: porto };
  const stored = encodeTripRequest(request);
  const disconnected = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (String(input).endsWith("/rpc/create_trip") && response.ok) throw new Error("Response lost after commit");
      return response;
    } },
  });
  successful(await disconnected.auth.setSession(session));
  await expect(createSupabaseTrip(disconnected, request.draft, request.id))
    .rejects.toThrow(/outcome is unknown/);
  const reopened = anonymousVisitor();
  successful(await reopened.auth.setSession(session));
  const restored = decodeTripRequest(stored);
  if (!restored) throw new Error("The request was not restored");
  const lost = anonymousVisitor();
  await expect(createSupabaseTrip(lost, restored.draft, restored.id, { ownerId: restored.ownerId }))
    .resolves.toMatchObject({ ok: false, error: { code: "recovery_session_required" } });
  expect((await lost.auth.getSession()).data.session).toBeNull();
  const replacement = await newUser("Replacement profile");
  await expect(createSupabaseTrip(replacement.client, restored.draft, restored.id, { ownerId: restored.ownerId }))
    .resolves.toMatchObject({ ok: false, error: { code: "recovery_session_required" } });
  await expect(tripReads(replacement.client).listMyTrips()).resolves.toEqual([]);
  await expect(createSupabaseTrip(reopened, restored.draft, restored.id, { ownerId: restored.ownerId }))
    .resolves.toEqual({ ok: true, data: { id: request.id } });
  await expect(tripReads(reopened).listMyTrips()).resolves.toMatchObject([{ id: request.id }]);
  expect(successful(await reopened.from("trip_members").select("user_id, role").eq("trip_id", request.id)))
    .toEqual([{ user_id: creator, role: "organizer" }]);
});

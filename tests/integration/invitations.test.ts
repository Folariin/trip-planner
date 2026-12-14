import { moneyFixture } from "./money-fixtures";
import { randomUUID } from "node:crypto";
import { createClient, type Session } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { readInviteCode, readInviteMembership, readTripPreview } from "@/lib/api/sources/invite-reads";
import { joinSupabaseTrip } from "@/lib/api/sources/invite-writes";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { readCurrentUser, supabaseIdentity } from "@/lib/auth/supabase";
import type { Database } from "@/lib/supabase/database.types";
import { anonymousVisitor, localStack, newUser, type TestClient } from "./local-stack";

function data<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data == null) throw new Error(result.error?.message ?? "Missing test data");
  return result.data;
}

async function sessionOf(client: TestClient): Promise<Session> {
  const result = await client.auth.getSession();
  if (result.error || !result.data.session) throw new Error("Test session unavailable");
  return result.data.session;
}

async function createTrip() {
  const organizer = await newUser("Organizer");
  const tripId = randomUUID();
  data(await organizer.client.rpc("create_trip", {
    p_trip_id: tripId, p_name: "Porto weekend", p_destination: "Porto", p_currency: "EUR",
  }));
  const code = data(await organizer.client.rpc("get_trip_invite_code", { p_trip_id: tripId }));
  return { organizer, tripId, code };
}

async function anotherClient(client: TestClient) {
  const other = anonymousVisitor();
  data(await other.auth.setSession(await sessionOf(client)));
  return other;
}

it("allows a visitor to see exactly the invite projection without returning IDs or opening any trip table", async () => {
  const { organizer, tripId, code } = await createTrip();
  const former = await newUser("Former");
  data(await former.client.rpc("join_trip", { p_invite_code: code, p_display_name: "Former" }));
  expect((await former.client.rpc("leave_trip", { p_trip_id: tripId })).error).toBeNull();

  const visitor = anonymousVisitor();
  const projection = data(await visitor.rpc("get_trip_preview", { p_invite_code: code }).single());
  expect(projection).toEqual({
    name: "Porto weekend", destination: "Porto", start_date: null, end_date: null, member_names: ["Organizer"],
  });
  expect(JSON.stringify(projection)).not.toContain(tripId);
  expect(JSON.stringify(projection)).not.toContain(organizer.id);
  expect(JSON.stringify(projection)).not.toContain(code);
  expect((await visitor.from("trips").select("id").eq("id", tripId)).error?.code).toBe("42501");
  expect((await visitor.rpc("get_trip_invite_code", { p_trip_id: tripId })).error?.code).toBe("42501");
  expect((await visitor.rpc("get_invite_membership", { p_invite_code: code })).error?.code).toBe("42501");
  expect((await visitor.from("profiles").select("display_name")).error?.code).toBe("42501");
  expect((await visitor.rpc("join_trip", { p_invite_code: code, p_display_name: "Stranger" })).error?.code).toBe("42501");
  await expect(readTripPreview(visitor, "0000000000000000")).resolves.toBeNull();
  await expect(readTripPreview(visitor, tripId)).resolves.toBeNull();
  expect((await visitor.auth.getSession()).data.session).toBeNull();

  const outsider = await newUser("Outsider");
  const account = await readCurrentUser(outsider.client);
  await expect(readInviteMembership(outsider.client, code, account)).resolves.toBeNull();
  await expect(readInviteCode(outsider.client, tripId, account)).resolves.toBeNull();
  await expect(readInviteCode(former.client, tripId, await readCurrentUser(former.client))).resolves.toBeNull();
  expect(data(await former.client.from("trips").select("name").eq("id", tripId).single())).toEqual({ name: "Porto weekend" });
  expect((await former.client.from("trips").select("invite_code").eq("id", tripId)).error?.code).toBe("42501");
  expect((await former.client.from("trips").select("id").eq("invite_code", code)).error?.code).toBe("42501");
  expect((await organizer.client.from("trips").select("invite_code").eq("id", tripId)).error?.code).toBe("42501");
  await expect(readInviteCode(organizer.client, tripId, await readCurrentUser(organizer.client))).resolves.toBe(code);
  expect(code).toMatch(/^[0-9a-f]{32}$/);
});

it("signs in a first-time joiner on submit and connects My Trips, People, and the existing-member lookup", async () => {
  const { organizer, tripId, code } = await createTrip();
  const client = anonymousVisitor();
  const auth = supabaseIdentity(client);
  await expect(readTripPreview(client, code)).resolves.toMatchObject({ name: "Porto weekend" });
  expect((await client.auth.getSession()).data.session).toBeNull();
  await expect(joinSupabaseTrip(client, auth, code, "   Bea   ")).resolves.toEqual({ ok: true, data: { tripId } });
  const me = await readCurrentUser(client);
  expect(me?.displayName).toBe("Bea");
  await expect(readInviteMembership(client, code, me)).resolves.toEqual({ tripId, status: "active" });
  await expect(tripReads(client).listMyTrips()).resolves.toMatchObject([{ id: tripId, memberCount: 2, myStatus: "active" }]);
  const trip = await tripReads(organizer.client).getTrip(tripId);
  expect(trip?.members).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: me?.id, displayName: "Bea", role: "member", status: "active" }),
  ]));
  await expect(joinSupabaseTrip(organizer.client, supabaseIdentity(organizer.client), code))
    .resolves.toEqual({ ok: true, data: { tripId } });
  expect((await tripReads(organizer.client).getTrip(tripId))?.members.find((member) => member.id === organizer.id)?.role)
    .toBe("organizer");
});

it("deduplicates concurrent first joins and preserves the profile on repeated joins", async () => {
  const { tripId, code } = await createTrip();
  const { client, id } = await newUser();
  const concurrent = await anotherClient(client);
  const args = { p_invite_code: code, p_display_name: "Bea", p_expected_user: id };
  const replies = await Promise.all([client.rpc("join_trip", args), concurrent.rpc("join_trip", args)]);
  for (const reply of replies) expect(data(reply)).toBe(tripId);
  expect(data(await client.rpc("join_trip", { ...args, p_display_name: "Changed" }))).toBe(tripId);
  expect((await readCurrentUser(client))?.displayName).toBe("Bea");
  expect(data(await client.from("trip_members").select("user_id,role").eq("trip_id", tripId).eq("user_id", id)))
    .toEqual([{ user_id: id, role: "member" }]);
  expect(data(await client.from("activity").select("action").eq("trip_id", tripId).eq("actor_id", id)))
    .toEqual([{ action: "member.joined" }]);
});

it("reactivates a former organizer once as a member and preserves earlier shares and settlements", async () => {
  const { organizer, tripId, code } = await createTrip();
  const member = await newUser("Bea");
  data(await member.client.rpc("join_trip", { p_invite_code: code }));
  expect((await organizer.client.rpc("set_member_role", { p_trip_id: tripId, p_user_id: member.id, p_role: "organizer" })).error).toBeNull();
  const earlier = data(await member.client.from("trip_members").select("joined_at,role")
    .eq("trip_id", tripId).eq("user_id", member.id).single());
  expect(earlier.role).toBe("organizer");
  data(await moneyFixture(organizer.client, "create_expense", {
    p_trip_id: tripId, p_title: "Dinner", p_amount_cents: 100, p_paid_by: organizer.id,
    p_shares: [{ user_id: organizer.id, share_cents: 50 }, { user_id: member.id, share_cents: 50 }],
  }));
  const settlement = data(await moneyFixture(member.client, "record_settlement", {
    p_trip_id: tripId, p_to_user: organizer.id, p_amount_cents: 20,
  }));
  expect((await moneyFixture(organizer.client, "confirm_settlement", { p_settlement_id: settlement })).error).toBeNull();
  expect((await member.client.rpc("leave_trip", { p_trip_id: tripId })).error).toBeNull();
  const me = await readCurrentUser(member.client);
  await expect(readInviteMembership(member.client, code, me)).resolves.toEqual({ tripId, status: "left" });
  const oldMoney = [await tripReads(member.client).listExpenses(tripId), await tripReads(member.client).listSettlements(tripId)];

  const other = await anotherClient(member.client);
  const args = { p_invite_code: code, p_expected_user: member.id };
  for (const reply of await Promise.all([member.client.rpc("join_trip", args), other.rpc("join_trip", args)])) {
    expect(data(reply)).toBe(tripId);
  }
  expect(data(await member.client.from("trip_members").select("joined_at,role,status,left_at")
    .eq("trip_id", tripId).eq("user_id", member.id).single())).toEqual({ ...earlier, role: "member", status: "active", left_at: null });
  expect(data(await member.client.from("activity").select("action")
    .eq("trip_id", tripId).eq("actor_id", member.id).eq("action", "member.rejoined"))).toEqual([{ action: "member.rejoined" }]);
  await expect(tripReads(member.client).listMyTrips()).resolves.toMatchObject([{ id: tripId, myStatus: "active", myNetCents: -30 }]);
  expect([await tripReads(member.client).listExpenses(tripId), await tripReads(member.client).listSettlements(tripId)]).toEqual(oldMoney);
});

it("keeps an active organizer’s privileges on repeated joins", async () => {
  const { organizer, tripId, code } = await createTrip();
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(data(await organizer.client.rpc("join_trip", { p_invite_code: code, p_expected_user: organizer.id }))).toBe(tripId);
  }
  expect(data(await organizer.client.from("trip_members").select("role,status").eq("trip_id", tripId)
    .eq("user_id", organizer.id).single())).toEqual({ role: "organizer", status: "active" });
});

it("recovers a committed join after a dropped response and refuses a retry from a lost session", async () => {
  const { tripId, code } = await createTrip();
  const { client, id } = await newUser();
  const { url, key } = localStack();
  const disconnected = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const result = await fetch(input, init);
      if (String(input).endsWith("/rpc/join_trip") && result.ok) throw new Error("Response lost after commit");
      return result;
    } },
  });
  data(await disconnected.auth.setSession(await sessionOf(client)));
  await expect(joinSupabaseTrip(disconnected, supabaseIdentity(disconnected), code, "Bea"))
    .rejects.toThrow(/outcome is unknown/);

  await expect(readInviteMembership(client, code, await readCurrentUser(client))).resolves.toEqual({ tripId, status: "active" });
  const visitor = anonymousVisitor();
  await expect(joinSupabaseTrip(visitor, supabaseIdentity(visitor), code, "Bea", { expectedUser: id }))
    .resolves.toMatchObject({ ok: false, error: { code: "recovery_session_required" } });
  expect((await visitor.auth.getSession()).data.session).toBeNull();
  await expect(joinSupabaseTrip(client, supabaseIdentity(client), code, undefined, { expectedUser: id }))
    .resolves.toEqual({ ok: true, data: { tripId } });
  expect(data(await client.from("trip_members").select("user_id").eq("trip_id", tripId).eq("user_id", id))).toEqual([{ user_id: id }]);
});

it("allows trip metadata edits while protecting identifiers and timestamps", async () => {
  const { organizer, tripId } = await createTrip();
  const client = organizer.client;
  const forbiddenWrites = [
    { id: crypto.randomUUID() },
    { created_by: organizer.id },
    { created_at: "2026-01-01T00:00:00Z" },
    { updated_at: "2026-01-01T00:00:00Z" },
  ];
  for (const fields of forbiddenWrites) {
    expect((await client.from("trips").insert({ name: "Protected columns", ...fields })).error?.code).toBe("42501");
    expect((await client.from("trips").update(fields).eq("id", tripId)).error?.code).toBe("42501");
  }
  const changes = { name: "Edited trip", destination: "Toronto", start_date: "2026-10-01", end_date: "2026-10-03", currency: "CAD" };
  expect(data(await client.from("trips").update(changes).eq("id", tripId)
    .select("name,destination,start_date,end_date,currency").single())).toEqual(changes);
});

it("lets only the organizer explicitly rotate the link and leaves existing membership intact", async () => {
  const { organizer, tripId, code } = await createTrip();
  const member = await newUser("Member");
  data(await member.client.rpc("join_trip", { p_invite_code: code }));
  expect((await member.client.rpc("reset_invite_code", { p_trip_id: tripId })).error).not.toBeNull();
  expect((await organizer.client.from("trips").insert({ name: "Chosen code", invite_code: code })).error?.code).toBe("42501");
  expect((await organizer.client.from("trips").update({ invite_code: code }).eq("id", tripId)).error?.code).toBe("42501");
  const replacement = data(await organizer.client.rpc("reset_invite_code", { p_trip_id: tripId }));
  expect(replacement).toMatch(/^[0-9a-f]{32}$/);
  expect(replacement).not.toBe(code);
  await expect(readTripPreview(anonymousVisitor(), code)).resolves.toBeNull();
  await expect(readTripPreview(anonymousVisitor(), replacement)).resolves.toMatchObject({ name: "Porto weekend" });
  expect((await member.client.rpc("join_trip", { p_invite_code: code })).error?.code).toBe("PT404");
  await expect(readInviteMembership(member.client, replacement, await readCurrentUser(member.client)))
    .resolves.toEqual({ tripId, status: "active" });
  await expect(tripReads(member.client).listMyTrips()).resolves.toMatchObject([{ id: tripId, memberCount: 2 }]);
});

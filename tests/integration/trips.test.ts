import { randomUUID } from "node:crypto";
import { createClient, type Session } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { tripReads } from "@/lib/api/sources/trip-reads";
import { createSupabaseTrip } from "@/lib/api/sources/trip-writes";
import { supabaseIdentity } from "@/lib/auth/supabase";
import type { Database } from "@/lib/supabase/database.types";
import { anonymousVisitor, localStack, newUser, type TestClient } from "./local-stack";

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
  it("keeps a first-time creator's draft through name entry and reuses the same account", async () => {
    const client = anonymousVisitor();
    const identity = supabaseIdentity(client);
    const request = randomUUID();
    await expect(tripReads(client).listMyTrips()).resolves.toEqual([]);
    const saved = await identity.saveDisplayName("Organizer");
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error(saved.error.message);
    const userId = saved.data.id;
    await expect(createSupabaseTrip(client, identity, porto, request)).resolves.toEqual({
      ok: true, data: { id: request },
    });

    const session = await sessionOf(client);
    const reopened = anonymousVisitor();
    successful(await reopened.auth.setSession(session));
    const reads = tripReads(reopened);
    await expect(reads.getTrip(request)).resolves.toEqual({
      ...porto, id: request,
      members: [{ id: userId, displayName: "Organizer", role: "organizer", status: "active", joinedAt: expect.any(String) }],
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
    await expect(createSupabaseTrip(client, identity, porto, request))
      .resolves.toMatchObject({ ok: false, error: { code: "profile_required" } });
    await expect(identity.saveDisplayName("Returning"))
      .resolves.toMatchObject({ ok: true, data: { id } });
    await expect(createSupabaseTrip(client, identity, porto, request))
      .resolves.toEqual({ ok: true, data: { id: request } });
  });

  it("deduplicates concurrent requests and retries after an ignored response", async () => {
    const { client, id } = await newUser("Returning");
    const otherTab = anonymousVisitor();
    successful(await otherTab.auth.setSession(await sessionOf(client)));
    const request = randomUUID();
    const args = { p_trip_id: request, p_name: "Porto", p_currency: "EUR" };
    const replies = await Promise.all([client.rpc("create_trip", args), otherTab.rpc("create_trip", args)]);
    for (const reply of replies) expect(successful(reply)).toBe(request);

    const retry = await createSupabaseTrip(client, supabaseIdentity(client), porto, request);
    expect(retry).toEqual({ ok: true, data: { id: request } });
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

  it("reads a left member's real items, expenses and settlements with confirmed-only balances", async () => {
    const alex = await newUser("Alex");
    const bea = await newUser("Bea");
    const id = randomUUID();
    successful(await alex.client.rpc("create_trip", { p_trip_id: id, p_name: "Porto", p_currency: "EUR" }));
    const { invite_code } = successful(await alex.client.from("trips").select("invite_code").eq("id", id).single());
    successful(await bea.client.rpc("join_trip", { p_invite_code: invite_code, p_display_name: "Bea" }));
    const item = successful(await alex.client.from("items").insert({
      trip_id: id, title: "Lunch", status: "planned", estimated_cost_cents: 0,
    }).select("id").single());
    successful(await alex.client.rpc("create_expense", {
      p_trip_id: id, p_title: "Lunch", p_amount_cents: 100, p_paid_by: alex.id, p_item_id: item.id,
      p_shares: [{ user_id: alex.id, share_cents: 50 }, { user_id: bea.id, share_cents: 50 }],
    }));
    const confirmed = successful(await bea.client.rpc("record_settlement", {
      p_trip_id: id, p_to_user: alex.id, p_amount_cents: 20,
    }));
    expect((await alex.client.rpc("confirm_settlement", { p_settlement_id: confirmed })).error).toBeNull();
    successful(await bea.client.rpc("record_settlement", { p_trip_id: id, p_to_user: alex.id, p_amount_cents: 10 }));
    expect((await bea.client.rpc("leave_trip", { p_trip_id: id })).error).toBeNull();

    const reads = tripReads(bea.client);
    await expect(reads.listMyTrips()).resolves.toMatchObject([{ id, myStatus: "left", memberCount: 1, myNetCents: -30 }]);
    await expect(reads.getTrip(id)).resolves.toMatchObject({
      members: expect.arrayContaining([{ id: bea.id, displayName: "Bea", status: "left", role: "member", joinedAt: expect.any(String) }]),
    });
    await expect(reads.listItems(id)).resolves.toMatchObject([{ id: item.id, estimatedCents: 0 }]);
    await expect(reads.listExpenses(id)).resolves.toMatchObject([{ amountCents: 100, itemId: item.id }]);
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
      global: { fetch: (input, init) => String(input).includes("/rest/v1/items?")
        ? Promise.resolve(Response.json({ message: "private database detail" }, { status: 503 }))
        : fetch(input, init) },
    });
    successful(await client.auth.setSession(session));
    const reads = tripReads(client);
    await expect(reads.getTrip(id)).resolves.toMatchObject({ id });
    await expect(reads.listItems(id)).rejects.toThrow(/^Trip data could not be loaded$/);
  });
});

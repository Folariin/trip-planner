import { moneyFixture } from "./money-fixtures";
/**
 * API privileges and Row Level Security, checked through the real API (Auth + PostgREST) of the
 * local stack: what the database tests check in SQL, seen the way the app will see it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonymousVisitor, newUser, type TestClient } from "./local-stack";

/** The same client without the generated types, to call functions the API must not offer. */
const untyped = (client: TestClient) => client as unknown as SupabaseClient;

const TABLES = ["profiles", "trips", "trip_members", "items", "item_participants", "expenses", "expense_shares", "settlements", "activity"] as const;
const PERMISSION_DENIED = "42501";

describe("anonymous visitors (no session)", () => {
  const visitor = anonymousVisitor();

  it.each(TABLES)("can't read %s", async (table) => {
    const { data, error } = await visitor.from(table).select("*").limit(1);
    expect(data).toBeNull();
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("can't create a trip", async () => {
    const { error } = await visitor.from("trips").insert({ name: "Nope" });
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("can't call app functions", async () => {
    const join = await visitor.rpc("join_trip", { p_invite_code: "x", p_display_name: "x" });
    expect(join.error).not.toBeNull();
    const preview = await visitor.rpc("get_trip_preview", { p_invite_code: "x" });
    expect(preview.error).toBeNull();
    expect(preview.data).toEqual([]);
  });
});

describe("signed-in users", () => {
  let alex: { client: TestClient; id: string };
  let bea: { client: TestClient; id: string };
  let cal: { client: TestClient; id: string }; // never joins
  let tripId: string;
  let inviteCode: string;
  let itemId: string;

  beforeAll(async () => {
    alex = await newUser("Alex");
    bea = await newUser("Bea");
    cal = await newUser("Cal");
    const { data, error } = await alex.client.from("trips").insert({ name: "Integration trip" }).select("id").single();
    if (error) throw error;
    tripId = data.id;
    const invitation = await alex.client.rpc("get_trip_invite_code", { p_trip_id: tripId });
    if (invitation.error || !invitation.data) throw invitation.error ?? new Error("Missing invite");
    inviteCode = invitation.data;
  });

  it("the creator sees the trip and is its organizer", async () => {
    const { data } = await alex.client.from("trip_members").select("user_id, role").eq("trip_id", tripId);
    expect(data).toEqual([{ user_id: alex.id, role: "organizer" }]);
  });

  it("someone else can't see it", async () => {
    const trips = await bea.client.from("trips").select("id").eq("id", tripId);
    expect(trips.error).toBeNull();
    expect(trips.data).toEqual([]);
    const profiles = await bea.client.from("profiles").select("id").eq("id", alex.id);
    expect(profiles.data).toEqual([]);
  });

  it("someone else can't change it", async () => {
    const { data } = await bea.client.from("trips").update({ name: "Hijacked" }).eq("id", tripId).select("id");
    expect(data).toEqual([]);
    const check = await alex.client.from("trips").select("name").eq("id", tripId).single();
    expect(check.data?.name).toBe("Integration trip");
  });

  it("nobody can add themselves to a trip or write money directly", async () => {
    const member = await bea.client.from("trip_members").insert({ trip_id: tripId, user_id: bea.id });
    expect(member.error?.code).toBe(PERMISSION_DENIED);
    const expense = await alex.client.from("expenses").insert({ trip_id: tripId, title: "x", amount_cents: 100, paid_by: alex.id });
    expect(expense.error?.code).toBe(PERMISSION_DENIED);
  });

  it("joining with the invite code gives access to the trip and its members", async () => {
    const joined = await bea.client.rpc("join_trip", { p_invite_code: inviteCode, p_display_name: "Bea" });
    expect(joined.error).toBeNull();
    expect(joined.data).toBe(tripId);
    const trips = await bea.client.from("trips").select("id").eq("id", tripId);
    expect(trips.data).toEqual([{ id: tripId }]);
    const names = await bea.client.from("profiles").select("display_name").order("display_name");
    expect(names.data?.map((p) => p.display_name)).toEqual(["Alex", "Bea"]);
  });

  it("rejects all unfinished money RPCs through PostgREST, including for an active organizer", async () => {
    const id = crypto.randomUUID();
    const shares = [{ user_id: alex.id, share_cents: 100 }];
    const expense = { p_title: "Fixture", p_amount_cents: 100, p_paid_by: alex.id, p_shares: shares };
    const attempted = [
      ["create_expense", { ...expense, p_trip_id: tripId }],
      ["update_expense", { ...expense, p_expense_id: id, p_split_type: "equal" }],
      ["delete_expense", { p_expense_id: id }],
      ["join_expense", { p_expense_id: id }],
      ["remove_from_expense", { p_expense_id: id, p_user_id: alex.id }],
      ["record_settlement", { p_trip_id: tripId, p_to_user: bea.id, p_amount_cents: 1 }],
      ["confirm_settlement", { p_settlement_id: id }],
      ["cancel_settlement", { p_settlement_id: id }],
    ] as const;
    for (const client of [alex.client, bea.client, cal.client, anonymousVisitor()]) {
      for (const [name, args] of attempted) {
        expect((await untyped(client).rpc(name, args)).error?.code, name).toBe(PERMISSION_DENIED);
      }
    }
  });

  it("preserves readable expense shares while API removals are disabled", async () => {
    const created = await moneyFixture(alex.client, "create_expense", {
      p_trip_id: tripId,
      p_title: "Dinner",
      p_amount_cents: 1000,
      p_paid_by: alex.id,
      p_shares: [
        { user_id: alex.id, share_cents: 500 },
        { user_id: bea.id, share_cents: 500 },
      ],
    });
    expect(created.error).toBeNull();
    const shares = await bea.client.from("expense_shares").select("share_cents").eq("expense_id", created.data!);
    expect(shares.data?.map((s) => s.share_cents).reduce((a, b) => a + b, 0)).toBe(1000);
    const removed = await bea.client.rpc("remove_from_expense", { p_expense_id: created.data!, p_user_id: alex.id });
    expect(removed.error?.code).toBe("42501");
  });

  it("members see a trip's items and can add themselves to one; outsiders see nothing", async () => {
    const item = await alex.client.rpc("write_itinerary_item", {
      p_trip_id: tripId, p_actor_id: alex.id, p_request_id: crypto.randomUUID(), p_item: { title: "Tram 28", type: "transport" },
    });
    expect(item.error).toBeNull();
    itemId = item.data!;

    const seen = await bea.client.from("items").select("id").eq("trip_id", tripId);
    expect(seen.data).toEqual([{ id: itemId }]);
    const added = await alex.client.rpc("set_item_participation", { p_item_id: itemId, p_user_id: alex.id, p_expected_user: alex.id, p_taking_part: false });
    expect(added.error).toBeNull();
    const participants = await alex.client.from("item_participants").select("user_id").eq("item_id", itemId);
    expect(participants.data).toEqual([{ user_id: bea.id }]);

    expect((await cal.client.from("items").select("id").eq("id", itemId)).data).toEqual([]);
    expect((await cal.client.from("item_participants").select("user_id").eq("item_id", itemId)).data).toEqual([]);
    const intrude = await cal.client.from("item_participants").insert({ item_id: itemId, user_id: cal.id });
    expect(intrude.error?.code).toBe(PERMISSION_DENIED);
  });

  describe("the RLS helper functions can't be called over the API", () => {
    // Before migration 20261212010000 these answered for any trip, user or item.
    const probes: [string, (c: SupabaseClient) => PromiseLike<{ data: unknown; error: { code?: string } | null }>][] = [
      ["is_trip_member", (c) => c.rpc("is_trip_member", { p_trip_id: tripId, p_user_id: bea.id })],
      ["is_active_member", (c) => c.rpc("is_active_member", { p_trip_id: tripId, p_user_id: bea.id })],
      ["is_trip_organizer", (c) => c.rpc("is_trip_organizer", { p_trip_id: tripId })],
      ["shares_a_trip_with", (c) => c.rpc("shares_a_trip_with", { p_user_id: alex.id })],
      ["item_trip", (c) => c.rpc("item_trip", { p_item_id: itemId })],
      ["can_manage_expense", (c) => c.rpc("can_manage_expense", { p_expense_id: itemId })],
      ["private.is_trip_member", (c) => c.schema("private").rpc("is_trip_member", { p_trip_id: tripId, p_user_id: bea.id })],
      ["private.item_trip", (c) => c.schema("private").rpc("item_trip", { p_item_id: itemId })],
    ];

    it.each(probes)("%s: an outsider gets an error, not an answer", async (_name, call) => {
      const { data, error } = await call(untyped(cal.client));
      expect(data).toBeNull();
      expect(error).not.toBeNull();
    });

    it.each(probes)("%s: a member can't call it either", async (_name, call) => {
      const { data, error } = await call(untyped(alex.client));
      expect(data).toBeNull();
      expect(error).not.toBeNull();
    });
  });
});

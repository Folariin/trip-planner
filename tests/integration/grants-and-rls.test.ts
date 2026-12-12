/**
 * API privileges and Row Level Security, checked through the real API (Auth + PostgREST) of the
 * local stack: what the database tests check in SQL, seen the way the app will see it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { anonymousVisitor, newUser, type TestClient } from "./local-stack";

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
    expect(preview.error).not.toBeNull(); // opened to visitors, with limited fields, in PR E
  });
});

describe("signed-in users", () => {
  let alex: { client: TestClient; id: string };
  let bea: { client: TestClient; id: string };
  let tripId: string;
  let inviteCode: string;

  beforeAll(async () => {
    alex = await newUser("Alex");
    bea = await newUser("Bea");
    const { data, error } = await alex.client.from("trips").insert({ name: "Integration trip" }).select("id, invite_code").single();
    if (error) throw error;
    tripId = data.id;
    inviteCode = data.invite_code;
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

  it("money goes through functions, and only the payer can remove someone", async () => {
    const created = await alex.client.rpc("create_expense", {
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
    expect(removed.error?.message).toMatch(/Only the payer/);
  });
});

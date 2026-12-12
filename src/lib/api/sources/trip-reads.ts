import type { SupabaseClient } from "@supabase/supabase-js";
import { readCurrentUser } from "../../auth/supabase";
import { computeBalances } from "../../balances";
import type { Database } from "../../supabase/database.types";
import { isTripId } from "../trip-input";
import type { Item, Trip, TripExpense, TripSettlement, TripSummary } from "../types";

type Tables = Database["public"]["Tables"];
type Row<T extends keyof Tables> = Tables[T]["Row"];
type TripFields = Pick<Row<"trips">, "id" | "name" | "destination" | "start_date" | "end_date" | "currency">;
type ExpenseRow = Pick<Row<"expenses">, "id" | "trip_id" | "item_id" | "title" | "amount_cents" | "paid_by" | "split_type" | "created_by" | "created_at"> & {
  expense_shares: Pick<Row<"expense_shares">, "user_id" | "share_cents">[];
};
type SettlementRow = Pick<Row<"settlements">, "id" | "trip_id" | "from_user" | "to_user" | "amount_cents" | "confirmed_at">;
type ItemRow = Pick<Row<"items">, "id" | "trip_id" | "type" | "status" | "title" | "day" | "start_time" | "location" | "url" | "notes" | "estimated_cost_cents" | "created_by"> & {
  item_participants: Pick<Row<"item_participants">, "user_id">[];
};

const tripFields = "id,name,destination,start_date,end_date,currency";
const expenseFields = "id,trip_id,item_id,title,amount_cents,paid_by,split_type,created_by,created_at,expense_shares(user_id,share_cents)";
const settlementFields = "id,trip_id,from_user,to_user,amount_cents,confirmed_at";

function requireRead<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new Error("Trip data could not be loaded");
  return result.data;
}

function requireRows<T>(result: { data: T[] | null; error: unknown }): T[] {
  const rows = requireRead(result);
  if (!rows) throw new Error("Trip data could not be loaded");
  return rows;
}

function cents(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error("Trip data contains an unsupported amount");
  return value;
}

function tripDetails(row: TripFields) {
  return {
    id: row.id, name: row.name, destination: row.destination,
    startDate: row.start_date, endDate: row.end_date, currency: row.currency,
  };
}

export function mapItem(row: ItemRow): Item {
  return {
    id: row.id, tripId: row.trip_id, type: row.type, status: row.status, title: row.title,
    day: row.day, startTime: row.start_time?.slice(0, 5) ?? null, location: row.location,
    url: row.url, notes: row.notes, estimatedCents: row.estimated_cost_cents === null ? null : cents(row.estimated_cost_cents),
    participantIds: row.item_participants.map(({ user_id }) => user_id), createdBy: row.created_by,
  };
}

export function mapExpense(row: ExpenseRow): TripExpense {
  return {
    id: row.id, tripId: row.trip_id, itemId: row.item_id, title: row.title,
    amountCents: cents(row.amount_cents), paidBy: row.paid_by, splitType: row.split_type,
    createdBy: row.created_by, createdAt: row.created_at,
    shares: row.expense_shares.map((share) => ({ memberId: share.user_id, shareCents: cents(share.share_cents) })),
  };
}

export function mapSettlement(row: SettlementRow): TripSettlement {
  return {
    id: row.id, tripId: row.trip_id, from: row.from_user, to: row.to_user,
    amountCents: cents(row.amount_cents), confirmedAt: row.confirmed_at,
  };
}

/** The caller's cookie-authenticated client. RLS applies to every query and embedded row. */
export function tripReads(client: SupabaseClient<Database>) {
  let currentUser: ReturnType<typeof readCurrentUser> | undefined;
  const who = () => currentUser ??= readCurrentUser(client);
  const canRead = async (id: string) => isTripId(id) && !!(await who());

  return {
    getCurrentUser: who,

    async listMyTrips(): Promise<TripSummary[]> {
      const me = await who();
      if (!me) return [];
      const rows = requireRows(await client.from("trip_members")
        .select(`status,trips!inner(${tripFields},trip_members(user_id,status),expenses(${expenseFields}),settlements(${settlementFields}))`)
        .eq("user_id", me.id)
        .order("trip_id"));
      return rows.map(({ status, trips: trip }) => {
        const balances = computeBalances(
          trip.trip_members.map((member) => member.user_id),
          trip.expenses.map(mapExpense),
          trip.settlements.filter((row) => row.confirmed_at !== null).map(mapSettlement),
        );
        return {
          ...tripDetails(trip),
          memberCount: trip.trip_members.filter((member) => member.status === "active").length,
          myNetCents: cents(balances.find((balance) => balance.memberId === me.id)?.netCents ?? 0),
          myStatus: status,
        };
      });
    },

    async getTrip(id: string): Promise<Trip | null> {
      if (!(await canRead(id))) return null;
      const row = requireRead(await client.from("trips")
        .select(`${tripFields},trip_members(user_id,role,status,joined_at)`)
        .eq("id", id).maybeSingle());
      if (!row) return null;
      const members = [...row.trip_members].sort((a, b) =>
        a.joined_at.localeCompare(b.joined_at) || a.user_id.localeCompare(b.user_id));
      const profiles = members.length === 0 ? [] : requireRows(await client.from("profiles")
        .select("id,display_name").in("id", members.map((member) => member.user_id)));
      const names = new Map(profiles.map((profile) => [profile.id, profile.display_name]));
      return {
        ...tripDetails(row),
        members: members.map((member) => ({
          id: member.user_id, displayName: names.get(member.user_id) ?? "Trip member",
          role: member.role, status: member.status, joinedAt: member.joined_at,
        })),
      };
    },

    async listItems(id: string): Promise<Item[]> {
      if (!(await canRead(id))) return [];
      const rows = requireRows(await client.from("items")
        .select("id,trip_id,type,status,title,day,start_time,location,url,notes,estimated_cost_cents,created_by,item_participants(user_id)")
        .eq("trip_id", id).order("day").order("start_time").order("id"));
      return rows.map(mapItem);
    },

    async listExpenses(id: string): Promise<TripExpense[]> {
      if (!(await canRead(id))) return [];
      const rows = requireRows(await client.from("expenses").select(expenseFields)
        .eq("trip_id", id).order("created_at").order("id"));
      return rows.map(mapExpense);
    },

    async listSettlements(id: string): Promise<TripSettlement[]> {
      if (!(await canRead(id))) return [];
      const rows = requireRows(await client.from("settlements").select(settlementFields)
        .eq("trip_id", id).order("created_at").order("id"));
      return rows.map(mapSettlement);
    },
  };
}

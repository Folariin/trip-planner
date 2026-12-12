import type { SupabaseClient } from "@supabase/supabase-js";
import { readCurrentUser } from "../../auth/supabase";
import { assertValidExpense, computeBalances } from "../../balances";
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
type ItemRow = Pick<Row<"items">, "id" | "trip_id" | "type" | "status" | "title" | "day" | "start_time" | "location" | "url" | "notes" | "estimated_cost_cents" | "created_by" | "revision"> & {
  item_participants: Pick<Row<"item_participants">, "user_id">[];
};

const tripFields = "id,name,destination,start_date,end_date,currency";
const expenseFields = "id,trip_id,item_id,title,amount_cents,paid_by,split_type,created_by,created_at";
const settlementFields = "id,trip_id,from_user,to_user,amount_cents,confirmed_at";
const PAGE_SIZE = 200;
const TRIP_READ_CONCURRENCY = 4;

function requireRead<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new Error("Trip data could not be loaded");
  return result.data;
}

/**
 * PostgREST can cap a page below our requested size, including the first page.
 * Use the exact total to finish, advance by the actual row count, and require a
 * unique ordering from each caller. To-many relationships are paged independently.
 */
export async function readAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>,
  rowKey: (row: T) => string,
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  do {
    const result = await fetchPage(rows.length, rows.length + PAGE_SIZE - 1);
    const page = requireRead(result);
    if (page === null || result.count === null) throw new Error("Trip data could not be loaded");
    total ??= result.count;
    if (result.count !== total || rows.length + page.length > total || (!page.length && rows.length < total)) {
      throw new Error("Trip data changed while loading. Please retry.");
    }
    for (const row of page) {
      const key = rowKey(row);
      if (seen.has(key)) throw new Error("Trip data changed while loading. Please retry.");
      seen.add(key);
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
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
    participantIds: row.item_participants.map(({ user_id }) => user_id), createdBy: row.created_by, revision: row.revision,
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

  const membersFor = (id: string) => readAll(
    (from, to) => client.from("trip_members").select("user_id,role,status,joined_at", { count: "exact" })
      .eq("trip_id", id).order("joined_at").order("user_id").range(from, to),
    (member) => member.user_id,
  );

  async function expensesFor(id: string) {
    const [expenses, shares] = await Promise.all([
      readAll(
        (from, to) => client.from("expenses").select(expenseFields, { count: "exact" })
          .eq("trip_id", id).order("created_at").order("id").range(from, to),
        (expense) => expense.id,
      ),
      readAll(
        (from, to) => client.from("expense_shares")
          .select("expense_id,user_id,share_cents,expenses!inner(trip_id)", { count: "exact" })
          .eq("expenses.trip_id", id).order("expense_id").order("user_id").range(from, to),
        (share) => share.expense_id + ":" + share.user_id,
      ),
    ]);
    const byExpense = groupBy(shares, (share) => share.expense_id);
    const mapped = expenses.map((expense) => {
      const result = mapExpense({ ...expense, expense_shares: byExpense.get(expense.id) ?? [] });
      byExpense.delete(expense.id);
      // An expense may have changed between the two independently paginated reads.
      try {
        assertValidExpense(result);
      } catch {
        throw new Error("Trip costs changed while loading. Please retry.");
      }
      return result;
    });
    if (byExpense.size) throw new Error("Trip costs changed while loading. Please retry.");
    return mapped;
  }

  async function settlementsFor(id: string) {
    const settlements = await readAll(
      (from, to) => client.from("settlements").select(settlementFields, { count: "exact" })
        .eq("trip_id", id).order("created_at").order("id").range(from, to),
      (settlement) => settlement.id,
    );
    return settlements.map(mapSettlement);
  }

  return {
    getCurrentUser: who,

    async listMyTrips(): Promise<TripSummary[]> {
      const me = await who();
      if (!me) return [];
      const memberId = me.id;
      // Each membership embeds exactly one trip. Collections are loaded separately.
      const rows = await readAll(
        (from, to) => client.from("trip_members").select(`status,trips!inner(${tripFields})`, { count: "exact" })
          .eq("user_id", memberId).order("trip_id").range(from, to),
        ({ trips }) => trips.id,
      );
      async function summarize({ status, trips: trip }: (typeof rows)[number]): Promise<TripSummary> {
        const [members, expenses, settlements] = await Promise.all([
          membersFor(trip.id), expensesFor(trip.id), settlementsFor(trip.id),
        ]);
        const balances = computeBalances(
          members.map((member) => member.user_id),
          expenses,
          settlements.filter((row) => row.confirmedAt !== null),
        );
        const mine = balances.find((balance) => balance.memberId === memberId);
        if (!mine) throw new Error("Trip membership changed while loading. Please retry.");
        return {
          ...tripDetails(trip),
          memberCount: members.filter((member) => member.status === "active").length,
          myNetCents: cents(mine.netCents),
          myStatus: status,
        };
      }
      const summaries: TripSummary[] = [];
      for (let start = 0; start < rows.length; start += TRIP_READ_CONCURRENCY) {
        const batch = rows.slice(start, start + TRIP_READ_CONCURRENCY);
        summaries.push(...await Promise.all(batch.map(summarize)));
      }
      return summaries;
    },

    async getTrip(id: string): Promise<Trip | null> {
      if (!(await canRead(id))) return null;
      const row = requireRead(await client.from("trips").select(tripFields).eq("id", id).maybeSingle());
      if (!row) return null;
      const members = await membersFor(id);
      const names = new Map<string, string>();
      // Bound the IN filter as well as the number of records in a response.
      for (let start = 0; start < members.length; start += 100) {
        const ids = members.slice(start, start + 100).map((member) => member.user_id);
        const profiles = await readAll(
          (from, to) => client.from("profiles").select("id,display_name", { count: "exact" })
            .in("id", ids).order("id").range(from, to),
          (profile) => profile.id,
        );
        for (const profile of profiles) names.set(profile.id, profile.display_name);
      }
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
      const [items, participants] = await Promise.all([
        readAll(
          (from, to) => client.from("items")
            .select("id,trip_id,type,status,title,day,start_time,location,url,notes,estimated_cost_cents,created_by,revision", { count: "exact" })
            .eq("trip_id", id).order("day").order("start_time").order("id").range(from, to),
          (item) => item.id,
        ),
        readAll(
          (from, to) => client.from("item_participants").select("item_id,user_id,items!inner(trip_id)", { count: "exact" })
            .eq("items.trip_id", id).order("item_id").order("user_id").range(from, to),
          (participant) => participant.item_id + ":" + participant.user_id,
        ),
      ]);
      const byItem = groupBy(participants, (participant) => participant.item_id);
      return items.map((item) => mapItem({ ...item, item_participants: byItem.get(item.id) ?? [] }));
    },

    async listExpenses(id: string): Promise<TripExpense[]> {
      return await canRead(id) ? expensesFor(id) : [];
    },

    async listSettlements(id: string): Promise<TripSettlement[]> {
      return await canRead(id) ? settlementsFor(id) : [];
    },
  };
}

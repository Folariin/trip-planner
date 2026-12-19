/**
 * What a data source must provide for reads. There are two implementations:
 * - sources/demo.ts: the built-in sample trips (only with NEXT_PUBLIC_DATA_SOURCE=demo)
 * - sources/supabase.ts: the real database
 * Screens never import either directly; they use the functions in ../api/server.ts.
 */
import type { ActivityCursor, ActivityPage } from "../tripActivity";
import type { CurrentUser, FormerTrip, InviteMembership, Item, Trip, TripExpense, TripPreview, TripSettlement, TripSummary } from "./types";

export interface DataReads {
  /** Who's signed in with a saved name; null for a visitor (or an account that hasn't saved a name yet). */
  getCurrentUser(): Promise<CurrentUser | null>;
  listMyTrips(): Promise<TripSummary[]>;
  getTrip(tripId: string): Promise<Trip | null>;
  getFormerTrip(tripId: string, before?: string): Promise<FormerTrip | null>;
  getFormerPaymentNames(tripId: string): Promise<Record<string, string>>;
  getTripPreview(inviteCode: string): Promise<TripPreview | null>;
  getInviteMembership(inviteCode: string): Promise<InviteMembership | null>;
  getInvite(tripId: string): Promise<{ code: string; revision: number } | null>;
  listItems(tripId: string): Promise<Item[]>;
  listExpenses(tripId: string): Promise<TripExpense[]>;
  listSettlements(tripId: string): Promise<TripSettlement[]>;
  listActivity(tripId: string, before?: ActivityCursor): Promise<ActivityPage>;
}

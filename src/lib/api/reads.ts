/**
 * What a data source must provide for reads. There are two implementations:
 * - sources/demo.ts: the built-in sample trips (only with NEXT_PUBLIC_DATA_SOURCE=demo)
 * - sources/supabase.ts: the real database
 * Screens never import either directly; they use the functions in ../api/server.ts.
 */
import type { CurrentUser, Item, Trip, TripExpense, TripPreview, TripSettlement, TripSummary } from "./types";

export interface DataReads {
  getCurrentUser(): Promise<CurrentUser>;
  listMyTrips(): Promise<TripSummary[]>;
  getTrip(tripId: string): Promise<Trip | null>;
  getTripPreview(inviteCode: string): Promise<TripPreview | null>;
  listItems(tripId: string): Promise<Item[]>;
  listExpenses(tripId: string): Promise<TripExpense[]>;
  listSettlements(tripId: string): Promise<TripSettlement[]>;
}

/** A read the Supabase source doesn't implement yet. Thrown, never answered with sample data. */
export class NotConnectedError extends Error {
  readonly read: keyof DataReads;
  constructor(read: keyof DataReads, plannedFor: string) {
    super(`${read}() isn’t connected to the database yet (planned for ${plannedFor}).`);
    this.name = "NotConnectedError";
    this.read = read;
  }
}

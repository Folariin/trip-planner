/**
 * Supabase data source: the real database.
 *
 * Foundations only (PR B): the typed clients, session refresh and data-source switch exist, but
 * no read is implemented yet. Each read throws NotConnectedError; none returns sample data.
 * Reads are implemented in later PRs, replacing one method at a time:
 *   getCurrentUser                         → PR C (authentication and profile)
 *   listMyTrips, getTrip, items/expenses/
 *   settlements (read-only)                → PR D (trips)
 *   getTripPreview                         → PR E (invitations)
 * When every read is implemented, set SUPABASE_READS_CONNECTED to true.
 */
import { NotConnectedError, type DataReads } from "../reads";

/** False until every read below is implemented. While false, the app shows a "not connected yet" screen in Supabase mode. */
export const SUPABASE_READS_CONNECTED = false;

export const supabaseReads: DataReads = {
  getCurrentUser: () => Promise.reject(new NotConnectedError("getCurrentUser", "PR C: authentication and profile")),
  listMyTrips: () => Promise.reject(new NotConnectedError("listMyTrips", "PR D: trips")),
  getTrip: () => Promise.reject(new NotConnectedError("getTrip", "PR D: trips")),
  getTripPreview: () => Promise.reject(new NotConnectedError("getTripPreview", "PR E: invitations")),
  listItems: () => Promise.reject(new NotConnectedError("listItems", "PR D: trips")),
  listExpenses: () => Promise.reject(new NotConnectedError("listExpenses", "PR D: trips")),
  listSettlements: () => Promise.reject(new NotConnectedError("listSettlements", "PR D: trips")),
};

/**
 * Supabase data source: the real database. Server components only.
 *
 * Reads are connected one feature at a time (see SUPABASE_FEATURES in ../status.ts):
 *   getCurrentUser                         → PR C (authentication and profile) ✓
 *   listMyTrips, getTrip, items/expenses/
 *   settlements (read-only)                → PR D (trips)
 *   getTripPreview                         → PR E (invitations)
 * A read that isn't connected throws NotConnectedError; none returns sample data.
 */
import { readCurrentUser } from "../../auth/supabase";
import { NotConnectedError, type DataReads } from "../reads";

/** The cookie-based server client, loaded when needed so this module stays importable in tests. */
const serverClient = async () => (await import("../../supabase/server")).createClient();

export const supabaseReads: DataReads = {
  getCurrentUser: async () => readCurrentUser(await serverClient()),
  listMyTrips: () => Promise.reject(new NotConnectedError("listMyTrips", "PR D: trips")),
  getTrip: () => Promise.reject(new NotConnectedError("getTrip", "PR D: trips")),
  getTripPreview: () => Promise.reject(new NotConnectedError("getTripPreview", "PR E: invitations")),
  listItems: () => Promise.reject(new NotConnectedError("listItems", "PR D: trips")),
  listExpenses: () => Promise.reject(new NotConnectedError("listExpenses", "PR D: trips")),
  listSettlements: () => Promise.reject(new NotConnectedError("listSettlements", "PR D: trips")),
};

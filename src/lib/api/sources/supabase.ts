/** Cookie-authenticated reads for server components. */
import { cache } from "react";
import { NotConnectedError, type DataReads } from "../reads";
import { tripReads } from "./trip-reads";

const serverClient = cache(async () => (await import("../../supabase/server")).createClient());
const readTrips = cache(async () => tripReads(await serverClient()));

export const supabaseReads: DataReads = {
  getCurrentUser: async () => (await readTrips()).getCurrentUser(),
  listMyTrips: async () => (await readTrips()).listMyTrips(),
  getTrip: cache(async (id) => (await readTrips()).getTrip(id)),
  getTripPreview: () => Promise.reject(new NotConnectedError("getTripPreview", "PR E: invitations")),
  listItems: async (id) => (await readTrips()).listItems(id),
  listExpenses: async (id) => (await readTrips()).listExpenses(id),
  listSettlements: async (id) => (await readTrips()).listSettlements(id),
};

/** Cookie-authenticated reads for server components. */
import { cache } from "react";
import type { DataReads } from "../reads";
import { readInviteCode, readInviteMembership, readTripPreview } from "./invite-reads";
import { readActivityPage } from "./activity-reads";
import { tripReads } from "./trip-reads";

const serverClient = cache(async () => (await import("../../supabase/server")).createClient());
const readTrips = cache(async () => tripReads(await serverClient()));

export const supabaseReads: DataReads = {
  listActivity: async (id, before) => readActivityPage(await serverClient(), id, before),
  getCurrentUser: async () => (await readTrips()).getCurrentUser(),
  listMyTrips: async () => (await readTrips()).listMyTrips(),
  getTrip: cache(async (id) => (await readTrips()).getTrip(id)),
  getTripPreview: async (code) => readTripPreview(await serverClient(), code),
  getInviteMembership: async (code) => readInviteMembership(await serverClient(), code, await (await readTrips()).getCurrentUser()),
  getInviteCode: async (id) => readInviteCode(await serverClient(), id, await (await readTrips()).getCurrentUser()),
  listItems: async (id) => (await readTrips()).listItems(id),
  listExpenses: async (id) => (await readTrips()).listExpenses(id),
  listSettlements: async (id) => (await readTrips()).listSettlements(id),
};

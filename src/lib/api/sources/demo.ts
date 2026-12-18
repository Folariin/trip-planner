/**
 * Demo data source: the built-in sample trips, seen by Kim.
 * Used only when NEXT_PUBLIC_DATA_SOURCE=demo. Never used as a fallback.
 */
import { computeBalances } from "../../balances";
import type { DataReads } from "../reads";
import { sampleTrips, sampleUser } from "../sample-data";

const copy = <T>(value: T): T => structuredClone(value);

export const demoReads: DataReads = {
  async listActivity() { return { asOf: Date.now(), events: [], older: null, latest: null }; },
  async getCurrentUser() {
    return copy(sampleUser);
  },

  /** Every trip I'm or was in, with my balance from confirmed payments. */
  async listMyTrips() {
    return copy(
      Object.values(sampleTrips)
        .filter(({ trip }) => trip.members.some((m) => m.id === sampleUser.id))
        .map(({ trip, expenses, settlements }) => {
          const balances = computeBalances(
            trip.members.map((m) => m.id),
            expenses,
            settlements.filter((s) => s.confirmedAt),
          );
          return {
            id: trip.id,
            name: trip.name,
            destination: trip.destination,
            startDate: trip.startDate,
            endDate: trip.endDate,
            currency: trip.currency,
            memberCount: trip.members.filter((m) => m.status === "active").length,
            myNetCents: balances.find((b) => b.memberId === sampleUser.id)?.netCents ?? 0,
            myStatus: trip.members.find((m) => m.id === sampleUser.id)!.status,
          };
        }),
    );
  },

  async getTrip(tripId) {
    return sampleTrips[tripId] ? copy(sampleTrips[tripId].trip) : null;
  },

  async getTripPreview(inviteCode) {
    const found = Object.values(sampleTrips).find(({ trip }) => trip.inviteCode === inviteCode);
    if (!found) return null;
    const { trip } = found;
    return {
      demoTripId: trip.id,
      name: trip.name,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      memberNames: trip.members.filter((m) => m.status === "active" && m.id !== sampleUser.id).map((m) => m.displayName),
    };
  },

  async getFormerTrip() { return null; },
  async getFormerPaymentNames() { return {}; },

  async getInviteMembership() {
    return null;
  },

  async getInvite(tripId) {
    const code = sampleTrips[tripId]?.trip.inviteCode;
    return code ? { code, revision: 1 } : null;
  },

  async listItems(tripId) {
    return copy(sampleTrips[tripId]?.items ?? []);
  },

  async listExpenses(tripId) {
    return copy(sampleTrips[tripId]?.expenses ?? []);
  },

  async listSettlements(tripId) {
    return copy(sampleTrips[tripId]?.settlements ?? []);
  },
};

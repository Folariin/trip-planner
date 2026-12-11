/**
 * Sample data shown until the app is connected to Supabase.
 * A 5-person Lisbon trip, seen by Kim, who joined late.
 */
import { splitEvenly } from "../balances";
import type { CurrentUser, Item, Trip, TripExpense, TripSettlement, TripSummary } from "./types";

export const SAMPLE_TRIP_ID = "lisbon";
export const SAMPLE_INVITE_CODE = "lisbon-demo";

export const sampleUser: CurrentUser = { id: "kim", displayName: "Kim", hasEmail: false };

const ALL = ["alex", "sam", "jo", "dev", "kim"];

export const sampleTrip: Trip = {
  id: SAMPLE_TRIP_ID,
  name: "Lisbon long weekend",
  destination: "Lisbon, Portugal",
  startDate: "2027-06-12",
  endDate: "2027-06-15",
  currency: "USD",
  inviteCode: SAMPLE_INVITE_CODE,
  members: [
    { id: "alex", displayName: "Alex", role: "organizer", status: "active", joinedAt: "2026-11-02T18:00:00Z" },
    { id: "sam", displayName: "Sam", role: "member", status: "active", joinedAt: "2026-11-02T18:20:00Z" },
    { id: "jo", displayName: "Jo", role: "member", status: "active", joinedAt: "2026-11-03T09:10:00Z" },
    { id: "dev", displayName: "Dev", role: "member", status: "active", joinedAt: "2026-11-04T21:45:00Z" },
    { id: "kim", displayName: "Kim", role: "member", status: "active", joinedAt: "2026-12-10T19:30:00Z" },
  ],
};

const item = (i: Omit<Item, "tripId" | "location" | "url" | "notes"> & Partial<Item>): Item => ({
  tripId: SAMPLE_TRIP_ID,
  location: null,
  url: null,
  notes: null,
  ...i,
});

export const sampleItems: Item[] = [
  item({ id: "taxi", type: "transport", status: "booked", title: "Airport taxis", day: "2027-06-12", startTime: "14:30",
    estimatedCents: 6000, participantIds: [], createdBy: "sam", notes: "Two cars from arrivals" }),
  item({ id: "airbnb", type: "stay", status: "booked", title: "Alfama apartment", day: "2027-06-12", startTime: "15:00",
    estimatedCents: 100000, participantIds: [], createdBy: "alex", location: "Alfama", notes: "Door code in the booking email" }),
  item({ id: "dinner", type: "food", status: "planned", title: "Dinner at Taberna da Rua", day: "2027-06-12", startTime: "20:30",
    estimatedCents: 18000, participantIds: [], createdBy: "jo", location: "Rua dos Remédios" }),
  item({ id: "sintra", type: "activity", status: "booked", title: "Sintra day trip", day: "2027-06-13", startTime: "09:00",
    estimatedCents: 22500, participantIds: [], createdBy: "jo", notes: "Train from Rossio" }),
  item({ id: "hike", type: "activity", status: "planned", title: "Sunset walk to Miradouro da Graça", day: "2027-06-13",
    startTime: "19:30", estimatedCents: null, participantIds: ["alex", "jo", "kim"], createdBy: "alex" }),
  item({ id: "surf", type: "activity", status: "proposed", title: "Surf lesson in Cascais", day: "2027-06-14", startTime: "11:00",
    estimatedCents: 30000, participantIds: ["jo", "kim", "sam"], createdBy: "jo" }),
  item({ id: "market", type: "food", status: "planned", title: "Time Out Market", day: "2027-06-14", startTime: "19:00",
    estimatedCents: null, participantIds: [], createdBy: "dev", notes: "Everyone pays their own" }),
  item({ id: "kayak", type: "activity", status: "proposed", title: "Kayaking on the Tagus", day: null, startTime: null,
    estimatedCents: 20000, participantIds: [], createdBy: "sam" }),
];

const expense = (
  id: string, itemId: string | null, title: string, amountCents: number, paidBy: string, people: string[], createdAt: string,
): TripExpense => ({
  id, itemId, title, amountCents, paidBy, tripId: SAMPLE_TRIP_ID, splitType: "equal", createdBy: paidBy, createdAt,
  shares: splitEvenly(amountCents, people),
});

export const sampleExpenses: TripExpense[] = [
  expense("e-airbnb", "airbnb", "Alfama apartment", 100000, "alex", ALL, "2026-11-05T12:00:00Z"),
  expense("e-taxi", "taxi", "Airport taxis", 6000, "sam", ALL, "2026-11-20T08:00:00Z"),
  expense("e-sintra", "sintra", "Sintra palace tickets", 22500, "jo", ALL, "2026-11-28T16:30:00Z"),
  expense("e-groceries", null, "Groceries for the apartment", 8500, "dev", ["alex", "sam", "jo", "dev"], "2026-12-01T10:00:00Z"),
];

export const sampleSettlements: TripSettlement[] = [
  { id: "s-1", tripId: SAMPLE_TRIP_ID, from: "sam", to: "alex", amountCents: 10000, confirmedAt: null },
];

export const samplePastTrips: TripSummary[] = [
  { id: "banff", name: "Banff ski trip", destination: "Banff, Canada", startDate: "2026-02-06", endDate: "2026-02-09",
    currency: "USD", memberCount: 6, myNetCents: 0, myStatus: "active" },
];

/**
 * Sample data shown until the app is connected to Supabase, seen by Kim.
 *
 * Every trip in the list is a complete trip (members, items, expenses,
 * settlements), so the trip list and the trip pages always agree.
 *
 * Lisbon (upcoming): Kim joined late. Alex already added her to the apartment;
 * she isn't in the taxis, Sintra tickets or groceries yet (equal splits she can
 * join), or the cooking class (a custom split only Jo can change). Sam has sent
 * Alex a payment that Alex hasn't confirmed.
 *
 * Banff (past): everyone has paid Alex back and he confirmed it, so it's settled.
 */
import { splitEvenly } from "../balances";
import type { CurrentUser, Item, Member, Trip, TripExpense, TripSettlement } from "./types";

export interface SampleTrip {
  trip: Trip;
  items: Item[];
  expenses: TripExpense[];
  settlements: TripSettlement[];
}

export const SAMPLE_TRIP_ID = "lisbon";
export const SAMPLE_INVITE_CODE = "lisbon-demo";

export const sampleUser: CurrentUser = { id: "kim", displayName: "Kim", hasEmail: false };

const member = (id: string, displayName: string, joinedAt: string, role: Member["role"] = "member"): Member => ({
  id, displayName, role, status: "active", joinedAt,
});

const itemOf = (tripId: string) => (i: Omit<Item, "tripId" | "location" | "url" | "notes"> & Partial<Item>): Item => ({
  tripId, location: null, url: null, notes: null, ...i,
});

const equalExpense = (tripId: string) =>
  (id: string, itemId: string | null, title: string, amountCents: number, paidBy: string, people: string[], createdAt: string): TripExpense => ({
    id, itemId, title, amountCents, paidBy, tripId, splitType: "equal", createdBy: paidBy, createdAt,
    shares: splitEvenly(amountCents, people),
  });

// ------------------------------------------------------------------ Lisbon

const LIS = SAMPLE_TRIP_ID;
const lisItem = itemOf(LIS);
const lisExpense = equalExpense(LIS);
const LIS_EARLY = ["alex", "sam", "jo", "dev"];
const LIS_ALL = [...LIS_EARLY, "kim"];

const lisbon: SampleTrip = {
  trip: {
    id: LIS,
    name: "Lisbon long weekend",
    destination: "Lisbon, Portugal",
    startDate: "2027-06-12",
    endDate: "2027-06-15",
    currency: "USD",
    inviteCode: SAMPLE_INVITE_CODE,
    members: [
      member("alex", "Alex", "2026-11-02T18:00:00Z", "organizer"),
      member("sam", "Sam", "2026-11-02T18:20:00Z"),
      member("jo", "Jo", "2026-11-03T09:10:00Z"),
      member("dev", "Dev", "2026-11-04T21:45:00Z"),
      member("kim", "Kim", "2026-12-10T19:30:00Z"),
    ],
  },
  items: [
    lisItem({ id: "taxi", type: "transport", status: "booked", title: "Airport taxis", day: "2027-06-12", startTime: "14:30",
      estimatedCents: 6000, participantIds: [], createdBy: "sam", notes: "Two cars from arrivals" }),
    lisItem({ id: "airbnb", type: "stay", status: "booked", title: "Alfama apartment", day: "2027-06-12", startTime: "15:00",
      estimatedCents: 100000, participantIds: [], createdBy: "alex", location: "Alfama", notes: "Door code in the booking email" }),
    lisItem({ id: "dinner", type: "food", status: "planned", title: "Dinner at Taberna da Rua", day: "2027-06-12", startTime: "20:30",
      estimatedCents: 18000, participantIds: [], createdBy: "jo", location: "Rua dos Remédios" }),
    lisItem({ id: "sintra", type: "activity", status: "booked", title: "Sintra day trip", day: "2027-06-13", startTime: "09:00",
      estimatedCents: 22500, participantIds: [], createdBy: "jo", notes: "Train from Rossio" }),
    lisItem({ id: "cooking", type: "activity", status: "booked", title: "Pastel de nata class", day: "2027-06-13", startTime: "15:00",
      estimatedCents: 24000, participantIds: ["alex", "jo", "sam"], createdBy: "jo", notes: "Jo and Sam took the bigger kit" }),
    lisItem({ id: "walk", type: "activity", status: "planned", title: "Sunset walk to Miradouro da Graça", day: "2027-06-13",
      startTime: "19:30", estimatedCents: 0, participantIds: ["alex", "jo", "kim"], createdBy: "alex" }),
    lisItem({ id: "surf", type: "activity", status: "proposed", title: "Surf lesson in Cascais", day: "2027-06-14", startTime: "11:00",
      estimatedCents: 30000, participantIds: ["jo", "kim", "sam"], createdBy: "jo" }),
    lisItem({ id: "market", type: "food", status: "planned", title: "Time Out Market", day: "2027-06-14", startTime: "19:00",
      estimatedCents: null, participantIds: [], createdBy: "dev" }),
    lisItem({ id: "kayak", type: "activity", status: "proposed", title: "Kayaking on the Tagus", day: null, startTime: null,
      estimatedCents: 20000, participantIds: [], createdBy: "sam" }),
  ],
  expenses: [
    lisExpense("e-airbnb", "airbnb", "Alfama apartment", 100000, "alex", LIS_ALL, "2026-11-05T12:00:00Z"),
    lisExpense("e-taxi", "taxi", "Airport taxis", 6000, "sam", LIS_EARLY, "2026-11-20T08:00:00Z"),
    lisExpense("e-sintra", "sintra", "Sintra palace tickets", 22500, "jo", LIS_EARLY, "2026-11-28T16:30:00Z"),
    lisExpense("e-groceries", null, "Groceries for the apartment", 8500, "dev", LIS_EARLY, "2026-12-01T10:00:00Z"),
    {
      id: "e-cooking", itemId: "cooking", title: "Pastel de nata class", amountCents: 24000, paidBy: "jo", tripId: LIS,
      splitType: "custom", createdBy: "jo", createdAt: "2026-12-02T14:00:00Z",
      shares: [
        { memberId: "alex", shareCents: 6000 },
        { memberId: "sam", shareCents: 9000 },
        { memberId: "jo", shareCents: 9000 },
      ],
    },
  ],
  settlements: [{ id: "s-sam-alex", tripId: LIS, from: "sam", to: "alex", amountCents: 10000, confirmedAt: null }],
};

// ------------------------------------------------------------------ Banff (past, settled)

const BAN = "banff";
const banItem = itemOf(BAN);
const BAN_ALL = ["alex", "kim", "sam", "priya", "tom", "lee"];

const banff: SampleTrip = {
  trip: {
    id: BAN,
    name: "Banff ski trip",
    destination: "Banff, Canada",
    startDate: "2026-02-06",
    endDate: "2026-02-09",
    currency: "USD",
    inviteCode: "banff-demo",
    members: [
      member("alex", "Alex", "2025-12-01T12:00:00Z", "organizer"),
      member("kim", "Kim", "2025-12-01T12:30:00Z"),
      member("sam", "Sam", "2025-12-02T08:00:00Z"),
      member("priya", "Priya", "2025-12-02T09:00:00Z"),
      member("tom", "Tom", "2025-12-03T19:00:00Z"),
      member("lee", "Lee", "2025-12-05T20:00:00Z"),
    ],
  },
  items: [
    banItem({ id: "cabin", type: "stay", status: "booked", title: "Cabin in Canmore", day: "2026-02-06", startTime: "16:00",
      estimatedCents: 180000, participantIds: [], createdBy: "alex" }),
    banItem({ id: "ski", type: "activity", status: "booked", title: "Sunshine Village", day: "2026-02-07", startTime: "08:30",
      estimatedCents: null, participantIds: [], createdBy: "priya", notes: "Everyone bought their own lift ticket" }),
  ],
  expenses: [equalExpense(BAN)("e-cabin", "cabin", "Cabin in Canmore", 180000, "alex", BAN_ALL, "2025-12-10T12:00:00Z")],
  settlements: BAN_ALL.filter((id) => id !== "alex").map((id) => ({
    id: `s-${id}-alex`, tripId: BAN, from: id, to: "alex", amountCents: 30000, confirmedAt: "2026-02-12T18:00:00Z",
  })),
};

export const sampleTrips: Record<string, SampleTrip> = { [LIS]: lisbon, [BAN]: banff };

/**
 * The data API every screen uses.
 *
 * Status: PREVIEW. Reads return sample data; writes return a "not_implemented"
 * error. Each write names the database function it will call, so connecting
 * Supabase means replacing one function body at a time without touching screens.
 */
import { computeBalances } from "../balances";
import { sampleTrips, sampleUser } from "./sample-data";
import type {
  CurrentUser,
  ExpenseInput,
  Item,
  ItemInput,
  ItemStatus,
  MemberId,
  NewTrip,
  Result,
  Trip,
  TripExpense,
  TripPreview,
  TripSettlement,
  TripSummary,
} from "./types";

export * from "./types";

/** True while the app shows sample data and can't save. */
export const IS_PREVIEW = true;

const copy = <T>(value: T): T => structuredClone(value);

/** Every write returns this until it's connected. */
export function notImplemented<T = never>(action: string): Promise<Result<T>> {
  return Promise.resolve({
    ok: false,
    error: { code: "not_implemented", message: `${action} isn’t connected yet` },
  });
}

// ------------------------------------------------------------------ reads

export async function getCurrentUser(): Promise<CurrentUser> {
  return copy(sampleUser);
}

/** Every trip I'm or was in, with my balance from confirmed payments. */
export async function listMyTrips(): Promise<TripSummary[]> {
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
}

export async function getTrip(tripId: string): Promise<Trip | null> {
  return sampleTrips[tripId] ? copy(sampleTrips[tripId].trip) : null;
}

/** What someone sees on an invite link before joining. DB: get_trip_preview() */
export async function getTripPreview(inviteCode: string): Promise<TripPreview | null> {
  const found = Object.values(sampleTrips).find(({ trip }) => trip.inviteCode === inviteCode);
  if (!found) return null;
  const { trip } = found;
  return {
    tripId: trip.id,
    name: trip.name,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    memberNames: trip.members.filter((m) => m.status === "active" && m.id !== sampleUser.id).map((m) => m.displayName),
  };
}

export async function listItems(tripId: string): Promise<Item[]> {
  return copy(sampleTrips[tripId]?.items ?? []);
}

export async function listExpenses(tripId: string): Promise<TripExpense[]> {
  return copy(sampleTrips[tripId]?.expenses ?? []);
}

export async function listSettlements(tripId: string): Promise<TripSettlement[]> {
  return copy(sampleTrips[tripId]?.settlements ?? []);
}

// ------------------------------------------------------------------ trips and members

/** DB: insert into trips */
export const createTrip: (input: NewTrip) => Promise<Result<{ id: string }>> = () =>
  notImplemented("Creating a trip");

/** DB: update trips */
export const updateTrip: (tripId: string, input: Partial<NewTrip>) => Promise<Result<null>> = () =>
  notImplemented("Editing the trip");

/** DB: delete from trips (organizer only) */
export const deleteTrip: (tripId: string) => Promise<Result<null>> = () =>
  notImplemented("Deleting the trip");

/** DB: join_trip(code, display_name) */
export const joinTrip: (inviteCode: string, displayName: string) => Promise<Result<{ tripId: string }>> = () =>
  notImplemented("Joining a trip");

/** DB: leave_trip(trip) */
export const leaveTrip: (tripId: string) => Promise<Result<null>> = () =>
  notImplemented("Leaving the trip");

/** DB: reset_invite_code(trip) */
export const resetInviteCode: (tripId: string) => Promise<Result<{ inviteCode: string }>> = () =>
  notImplemented("Resetting the invite link");

/** DB: set_member_role(trip, user, role) */
export const setMemberRole: (tripId: string, userId: MemberId, role: "organizer" | "member") => Promise<Result<null>> = () =>
  notImplemented("Changing roles");

/** Auth: link an email to an anonymous account */
export const linkEmail: (email: string) => Promise<Result<null>> = () =>
  notImplemented("Linking an email");

// ------------------------------------------------------------------ planning

/** DB: insert into items */
export const createItem: (tripId: string, input: ItemInput) => Promise<Result<{ id: string }>> = () =>
  notImplemented("Adding to the plan");

/** DB: update items */
export const updateItem: (itemId: string, input: Partial<ItemInput>) => Promise<Result<null>> = () =>
  notImplemented("Editing the plan");

/** DB: update items set status */
export const setItemStatus: (itemId: string, status: ItemStatus) => Promise<Result<null>> = () =>
  notImplemented("Changing the status");

/** DB: delete from items (expenses are kept) */
export const deleteItem: (itemId: string) => Promise<Result<null>> = () =>
  notImplemented("Deleting from the plan");

/** DB: insert into / delete from item_participants */
export const setParticipation: (itemId: string, userId: MemberId, takingPart: boolean) => Promise<Result<null>> = () =>
  notImplemented("Saying you’re in or out");

// ------------------------------------------------------------------ money

/** DB: create_expense(...) */
export const createExpense: (tripId: string, input: ExpenseInput) => Promise<Result<{ id: string }>> = () =>
  notImplemented("Saving a cost");

/** DB: update_expense(...) */
export const updateExpense: (expenseId: string, input: ExpenseInput) => Promise<Result<null>> = () =>
  notImplemented("Editing a cost");

/** DB: delete_expense(expense) */
export const deleteExpense: (expenseId: string) => Promise<Result<null>> = () =>
  notImplemented("Deleting a cost");

/** DB: join_expense(expense) */
export const joinExpenses: (expenseIds: string[]) => Promise<Result<null>> = () =>
  notImplemented("Joining costs");

/** DB: remove_from_expense(expense, user) */
export const removeFromExpense: (expenseId: string, userId: MemberId) => Promise<Result<null>> = () =>
  notImplemented("Removing someone from a cost");

/** DB: record_settlement(trip, to_user, amount) */
export const recordSettlement: (tripId: string, toUser: MemberId, amountCents: number) => Promise<Result<{ id: string }>> = () =>
  notImplemented("Recording a payment");

/** DB: confirm_settlement(settlement) */
export const confirmSettlement: (settlementId: string) => Promise<Result<null>> = () =>
  notImplemented("Confirming a payment");

/** DB: cancel_settlement(settlement) */
export const cancelSettlement: (settlementId: string) => Promise<Result<null>> = () =>
  notImplemented("Cancelling a payment");

/**
 * The data API every screen uses. Safe to import from client components.
 *
 * - Reads live in ./server.ts (server components only) and go to the configured data source.
 * - Identity, trip creation, and joining work in Supabase mode. Other writes remain explicit stubs.
 */
import { isDemoMode } from "../config";
import type { JoinOptions } from "./sources/invite-writes";
import type { ExpenseRequest } from "./expense-request";
import type { ItemMutation } from "./item-input";
import type { TripCreationOptions } from "./sources/trip-writes";
import type { CurrentUser, ExpenseInput, MemberId, NewTrip, Result } from "./types";

export * from "./types";
export { isDemoMode };

/** Every write returns this until it's connected. */
export function notImplemented<T = never>(action: string): Promise<Result<T>> {
  return Promise.resolve({
    ok: false,
    error: { code: "not_implemented", message: `${action} isn’t connected yet` },
  });
}

// ------------------------------------------------------------------ you

/**
 * Auth + DB: signs you in anonymously if this is your first action, then creates or renames your
 * profile (insert into / update profiles). Never signs in twice on one device; see auth/identity.ts.
 */
export async function saveMyName(displayName: string): Promise<Result<CurrentUser>> {
  if (isDemoMode()) return notImplemented("Saving your name");
  try {
    const { browserIdentity } = await import("../auth/browser");
    return await browserIdentity().saveDisplayName(displayName);
  } catch {
    // Only reachable if the app is misconfigured (the browser client couldn't be created).
    return { ok: false, error: { code: "unavailable", message: "Saving isn’t available: the app isn’t configured correctly." } };
  }
}

// ------------------------------------------------------------------ trips and members

/** DB: create_trip() inserts once for the draft ID. */
export async function createTrip(
  input: NewTrip,
  requestId: string,
  options: Omit<TripCreationOptions, "readUser"> = {},
): Promise<Result<{ id: string }>> {
  if (isDemoMode()) return notImplemented("Creating a trip");
  const [{ createClient }, { createSupabaseTrip }] = await Promise.all([
    import("../supabase/client"),
    import("./sources/trip-writes"),
  ]);
  return createSupabaseTrip(createClient(), input, requestId, options);
}

/** DB: update trips */
export const updateTrip: (tripId: string, input: Partial<NewTrip>) => Promise<Result<null>> = () =>
  notImplemented("Editing the trip");

/** DB: delete from trips (organizer only) */
export const deleteTrip: (tripId: string) => Promise<Result<null>> = () =>
  notImplemented("Deleting the trip");

/** DB: join_trip() creates or reactivates membership for the verified caller. */
export async function joinTrip(code: string, displayName?: string, options: Omit<JoinOptions, "readUserId"> = {}): Promise<Result<{ tripId: string }>> {
  if (isDemoMode()) return notImplemented("Joining a trip");
  const [{ createClient }, { browserIdentity }, { joinSupabaseTrip }] = await Promise.all([
    import("../supabase/client"),
    import("../auth/browser"),
    import("./sources/invite-writes"),
  ]);
  return joinSupabaseTrip(createClient(), browserIdentity(), code, displayName, options);
}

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

/** DB: versioned and idempotent itinerary mutations. */
export async function writeItem(mutation: ItemMutation): Promise<Result<{ id: string }>> {
  if (isDemoMode()) return notImplemented("Editing the plan");
  const [{ createClient }, { writeSupabaseItem }] = await Promise.all([
    import("../supabase/client"),
    import("./sources/item-writes"),
  ]);
  return writeSupabaseItem(createClient(), mutation);
}

/** DB: set the desired attendance. A null member resets the item to Everyone. */
export async function setParticipation(itemId: string, userId: MemberId | null, takingPart: boolean, expectedUser: MemberId): Promise<Result<null>> {
  if (isDemoMode()) return notImplemented("Changing participation");
  const { createClient } = await import("../supabase/client");
  const { data, error, status } = await createClient().rpc("set_item_participation", {
    p_item_id: itemId, p_user_id: userId ?? undefined, p_taking_part: takingPart, p_expected_user: expectedUser,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && data === true) return { ok: true, data: null };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "You don’t have permission to change this participation." } };
  }
  if (error?.code === "PT409") return { ok: false, error: { code: "conflict", message: "Your signed-in profile changed. Reload Plan before changing participation." } };
  if (error?.code === "PT404") return { ok: false, error: { code: "not_found", message: "This item is no longer in the plan." } };
  if (error?.code?.startsWith("22")) return { ok: false, error: { code: "invalid", message: "Choose a valid participation option." } };
  throw new Error("Participation outcome is unknown");
}

// ------------------------------------------------------------------ money

/** DB: create_expense(...) */
export async function createExpense(request: ExpenseRequest): Promise<Result<{ id: string }>> {
  if (isDemoMode()) return notImplemented("Saving a cost");
  const [{ createClient }, { writeSupabaseExpense }] = await Promise.all([
    import("../supabase/client"),
    import("./sources/expense-writes"),
  ]);
  return writeSupabaseExpense(createClient(), request);
}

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

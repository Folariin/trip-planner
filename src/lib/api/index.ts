/**
 * The data API every screen uses. Safe to import from client components.
 *
 * - Reads live in ./server.ts (server components only) and go to the configured data source.
 * - Identity, trip creation, and joining work in Supabase mode. Other writes remain explicit stubs.
 */
import type { EnrollmentRequest } from "../expenseEnrollment";
import type { MembershipRequest } from "../tripMembership";
import { isDemoMode } from "../config";
import type { InviteRotation } from "./invite-request";
import type { JoinOptions } from "./sources/invite-writes";
import type { SettlementRequest } from "./settlement-request";
import type { ExpenseRequest } from "./expense-request";
import type { ItemMutation } from "./item-input";
import type { TripEditRequest } from "./trip-edit-request";
import type { TripCreationOptions } from "./sources/trip-writes";
import type { CurrentUser, MemberId, NewTrip, Result } from "./types";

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

/** Actor-bound trip editing with optimistic concurrency and exact retries. */
export async function updateTrip(request: TripEditRequest): Promise<Result<number>> {
  if (isDemoMode()) return notImplemented("Editing the trip");
  const [{ createClient }, { updateSupabaseTrip }] = await Promise.all([
    import("../supabase/client"), import("./sources/trip-writes"),
  ]);
  return updateSupabaseTrip(createClient(), request);
}

/** Trip deletion remains disabled. */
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

/** Actor-bound departure and organizer role changes. */
export async function writeTripMembership(request: MembershipRequest): Promise<Result<string>> {
  if (isDemoMode()) return notImplemented("Changing trip membership");
  const [{ createClient }, { writeSupabaseMembership }] = await Promise.all([
    import("../supabase/client"), import("./sources/membership-writes"),
  ]);
  return writeSupabaseMembership(createClient(), request);
}

export async function resetInviteCode(request: InviteRotation): Promise<Result<number>> {
  if (isDemoMode()) return notImplemented("Resetting the invite link");
  const [{ createClient }, { rotateSupabaseInvite }] = await Promise.all([
    import("../supabase/client"), import("./sources/invite-writes"),
  ]);
  return rotateSupabaseInvite(createClient(), request);
}

export async function recoverInviteJoin(
  code: string, attempt: { actorId: string; requestId: string; name?: string },
): Promise<Result<{ tripId: string }>> {
  if (isDemoMode()) return notImplemented("Recovering the invitation");
  const [{ createClient }, { recoverSupabaseInviteJoin }] = await Promise.all([
    import("../supabase/client"), import("./sources/invite-writes"),
  ]);
  return recoverSupabaseInviteJoin(createClient(), code, attempt);
}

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

/** DB: receipt-backed expense creation, correction and deletion. */
export async function writeExpense(request: ExpenseRequest): Promise<Result<{ id: string }>> {
  if (isDemoMode()) return notImplemented("Saving a cost");
  const [{ createClient }, { writeSupabaseExpense }] = await Promise.all([
    import("../supabase/client"),
    import("./sources/expense-writes"),
  ]);
  return writeSupabaseExpense(createClient(), request);
}

/** Receipt-backed enrollment and removal of equal expense shares. */
export async function writeExpenseEnrollment(request: EnrollmentRequest): Promise<Result<number>> {
  if (isDemoMode()) return notImplemented("Changing expense shares");
  const [{ createClient }, { writeSupabaseExpenseEnrollment }] = await Promise.all([
    import("../supabase/client"), import("./sources/enrollment-writes"),
  ]);
  return writeSupabaseExpenseEnrollment(createClient(), request);
}

/** Actor-bound payment record, confirmation and cancellation. */
export async function writeSettlement(request: SettlementRequest): Promise<Result<{ id: string }>> {
  if (isDemoMode()) return notImplemented("Changing payments");
  const [{ createClient }, { writeSupabaseSettlement }] = await Promise.all([
    import("../supabase/client"), import("./sources/settlement-writes"),
  ]);
  return writeSupabaseSettlement(createClient(), request);
}

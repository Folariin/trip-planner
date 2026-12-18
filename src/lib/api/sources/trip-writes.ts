import type { SupabaseClient } from "@supabase/supabase-js";
import { readCurrentUser } from "../../auth/supabase";
import type { Database } from "../../supabase/database.types";
import { isTripId, validateTrip } from "../trip-input";
import type { TripEditRequest } from "../trip-edit-request";
import type { TripCreationRequest } from "../trip-request";
import type { CurrentUser, NewTrip, Result } from "../types";

export interface TripCreationOptions {
  /** Undefined for a new attempt, null for an older saved request without an owner. */
  ownerId?: string | null;
  onAttempt?: (request: TripCreationRequest) => void;
  readUser?: () => Promise<CurrentUser | null>;
}

export async function createSupabaseTrip(
  client: SupabaseClient<Database>,
  draft: NewTrip,
  requestId: string,
  { ownerId, onAttempt, readUser = () => readCurrentUser(client) }: TripCreationOptions = {},
): Promise<Result<{ id: string }>> {
  let input = draft;
  if (ownerId === undefined) {
    const checked = validateTrip(draft);
    const message = checked.nameError || checked.dateError || checked.destinationError || checked.currencyError;
    if (message || !isTripId(requestId)) {
      return { ok: false, error: { code: "invalid", message: message ?? "Start a new trip draft and try again." } };
    }
    input = checked.input;
  }

  let me: CurrentUser | null;
  try {
    me = await readUser();
  } catch {
    return { ok: false, error: { code: "unavailable", message: "We couldn’t verify your session. Try again when the connection is back." } };
  }
  if (ownerId !== undefined && (!me || me.id !== ownerId)) {
    return { ok: false, error: { code: "recovery_session_required", message: "Retry requires the original profile. The trip may already exist." } };
  }
  if (!me) {
    return { ok: false, error: { code: "profile_required", message: "Add your name before creating a trip." } };
  }

  // Persist only when the write is about to leave the device, and keep the exact
  // submitted fields for retry even if validation rules change later.
  onAttempt?.({ id: requestId, ownerId: me.id, draft: input });
  const { data, error, status } = await client.rpc("create_trip", {
    p_trip_id: requestId,
    p_expected_creator: me.id,
    p_name: input.name,
    p_destination: input.destination,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_currency: input.currency,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && data) return { ok: true, data: { id: data } };
  if (error?.code === "PT412") {
    return { ok: false, error: { code: "profile_required", message: "Add your name before creating a trip." } };
  }
  if (error?.code === "PT409") {
    return { ok: false, error: { code: "conflict", message: "This request belongs to a different trip draft. Check My trips before starting again." } };
  }
  if (error?.code === "23514" || error?.code === "22007" || error?.code === "22008") {
    return { ok: false, error: { code: "invalid", message: "Check the trip name, destination, dates and currency." } };
  }
  if (error?.code === "42501" || status === 401 || status === 403) {
    return { ok: false, error: { code: "forbidden", message: "Your account couldn’t use this trip request. Check that you’re signed in with the original profile." } };
  }
  if (status === 429) {
    return { ok: false, error: { code: "rate_limited", message: "Too many attempts. Try again in a moment." } };
  }
  throw new Error("Trip creation outcome is unknown");
}
export async function updateSupabaseTrip(client: SupabaseClient<Database>, request: TripEditRequest): Promise<Result<number>> {
  const input = request.input;
  const { data, error, status } = await client.rpc("update_trip", {
    p_trip_id: request.tripId, p_actor_id: request.actorId, p_request_id: request.requestId,
    p_revision: request.revision, p_name: input.name, p_currency: input.currency,
    p_destination: input.destination, p_start_date: input.startDate, p_end_date: input.endDate,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && typeof data === "number") return { ok: true, data };
  if (error?.code === "PT409" || error?.code === "PT410") {
    return { ok: false, error: { code: "conflict", message: "The trip changed or this request no longer matches. Review the current details and your draft." } };
  }
  if (error?.code === "PT412") {
    return { ok: false, error: { code: "invalid", message: "Currency cannot change while estimates exist or after money has been recorded." } };
  }
  if (error?.code === "PGRST202" || status === 429) {
    return { ok: false, error: { code: "unavailable", message: "Trip editing is temporarily unavailable. Try again later." } };
  }
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "This profile cannot edit the trip. Active membership is required." } };
  }
  if ((status === 400 && error?.code?.startsWith("22")) || error?.code === "23514") {
    return { ok: false, error: { code: "invalid", message: "Check the trip name, destination, dates and currency." } };
  }
  throw new Error("Trip edit outcome is unknown");
}

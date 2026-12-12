import type { SupabaseClient } from "@supabase/supabase-js";
import type { Identity } from "../../auth/identity";
import type { Database } from "../../supabase/database.types";
import { isTripId, validateTrip } from "../trip-input";
import type { NewTrip, Result } from "../types";

export async function createSupabaseTrip(
  client: SupabaseClient<Database>,
  identity: Pick<Identity, "ensureSignedIn">,
  draft: NewTrip,
  requestId: string,
): Promise<Result<{ id: string }>> {
  const checked = validateTrip(draft);
  const message = checked.nameError || checked.dateError || checked.currencyError;
  if (message || !isTripId(requestId)) {
    return { ok: false, error: { code: "invalid", message: message ?? "Start a new trip draft and try again." } };
  }

  const signedIn = await identity.ensureSignedIn();
  if (!signedIn.ok) return signedIn;

  const { input } = checked;
  const { data, error, status } = await client.rpc("create_trip", {
    p_trip_id: requestId,
    p_name: input.name,
    p_destination: input.destination,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_currency: input.currency,
  });
  if (!error && data) return { ok: true, data: { id: data } };
  if (error?.code === "PT412") {
    return { ok: false, error: { code: "profile_required", message: "Add your name before creating a trip." } };
  }
  if (error?.code === "PT409") {
    return { ok: false, error: { code: "conflict", message: "This request belongs to a different trip draft. Check My trips before starting again." } };
  }
  if (error?.code === "23514" || error?.code === "22007" || error?.code === "22008") {
    return { ok: false, error: { code: "invalid", message: "Check the trip name, dates and currency." } };
  }
  if (error?.code === "42501" || status === 401 || status === 403) {
    return { ok: false, error: { code: "forbidden", message: "Your account couldn’t create this trip. Check that you’re signed in." } };
  }
  if (status === 429) {
    return { ok: false, error: { code: "rate_limited", message: "Too many attempts. Try again in a moment." } };
  }
  // Fetch failures and gateway errors can arrive after commit. Keep the draft ID for the retry.
  throw new Error("Trip creation outcome is unknown");
}

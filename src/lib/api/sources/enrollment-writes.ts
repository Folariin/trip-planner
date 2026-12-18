import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import type { EnrollmentRequest } from "../../expenseEnrollment";
import type { Result } from "../types";

export async function writeSupabaseExpenseEnrollment(client: SupabaseClient<Database>, request: EnrollmentRequest): Promise<Result<number>> {
  const { data, error, status } = await client.rpc("write_expense_enrollment", {
    p_trip_id: request.tripId, p_actor_id: request.actorId, p_request_id: request.requestId,
    p_changes: request.changes, p_remove_user: request.removeUser,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && data === request.changes.length) return { ok: true, data };
  if (error?.code === "PGRST202") return { ok: false, error: { code: "unavailable", message: "Expense enrollment is temporarily unavailable." } };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "This profile cannot change these expense shares." } };
  }
  if (error?.code === "PT409") return { ok: false, error: { code: "conflict", message: "The split or membership changed. Review the latest preview. No shares in this request were changed." } };
  if (error?.code?.startsWith("22")) return { ok: false, error: { code: "invalid", message: "The selected expense changes were invalid." } };
  throw new Error("Expense share write outcome is unknown");
}

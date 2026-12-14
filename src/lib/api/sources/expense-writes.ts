import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import { validExpense, type ExpenseRequest } from "../expense-request";
import type { Result } from "../types";

export async function writeSupabaseExpense(
  client: SupabaseClient<Database>, request: ExpenseRequest,
): Promise<Result<{ id: string }>> {
  if (!validExpense(request)) return { ok: false, error: { code: "invalid", message: "Check the title, amount, payer and split." } };
  const { data, error, status } = await client.rpc("create_expense", {
    p_trip_id: request.tripId, p_actor_id: request.actorId, p_request_id: request.requestId,
    p_title: request.title, p_amount_cents: request.amountCents, p_paid_by: request.paidBy,
    p_member_ids: request.memberIds, p_item_id: request.itemId ?? undefined,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && typeof data === "string") return { ok: true, data: { id: data } };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "Only your original signed-in profile with active membership can save this cost." } };
  }
  if (error?.code === "22023") return { ok: false, error: { code: "invalid", message: "Check the cost details and choose active trip members." } };
  if (error?.code === "PT404") return { ok: false, error: { code: "not_found", message: "This itinerary item is no longer in the trip." } };
  if (error?.code === "PT409") return { ok: false, error: { code: "conflict", message: "This request was already used for a different cost. Check Money for the saved cost." } };
  throw new Error("Expense write outcome is unknown");
}

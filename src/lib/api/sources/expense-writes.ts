import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import type { ExpenseRequest } from "../expense-request";
import type { Result } from "../types";

export async function writeSupabaseExpense(
  client: SupabaseClient<Database>, request: ExpenseRequest,
): Promise<Result<{ id: string }>> {
  const identity = { p_trip_id: request.tripId, p_actor_id: request.actorId, p_request_id: request.requestId };
  const details = {
    p_title: request.title, p_amount_cents: request.amountCents, p_paid_by: request.paidBy,
    p_member_ids: request.memberIds, p_custom_shares: request.customShares,
  };
  const target = { p_expense_id: request.expenseId!, p_revision: request.revision! };
  const query = request.operation === "delete" ? client.rpc("delete_expense", { ...identity, ...target, p_confirm_former_balances: request.confirmFormerBalances })
    : request.operation === "update" ? client.rpc("update_expense", { ...identity, ...target, ...details })
    : client.rpc("create_expense", { ...identity, ...details, p_item_id: request.itemId ?? undefined, p_expected_currency: request.expectedCurrency });
  const { data, error, status } = await query.abortSignal(AbortSignal.timeout(15_000));
  if (!error && typeof data === "string") return { ok: true, data: { id: data } };
  if (error?.code === "PGRST202") {
    return { ok: false, error: { code: "unavailable", message: "Expense changes are temporarily unavailable. Please try again later." } };
  }
  if (error?.code === "PT422") return { ok: false, error: {
    code: "conflict", message: "The trip currency changed or this draft predates currency protection. Check the currency and re-enter the amount before saving.",
  } };
  if (error?.code === "PT403") return { ok: false, error: {
    code: "forbidden", message: "Only the active payer or an organizer can remove participants or reduce an existing positive share to zero.",
  } };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "This profile does not have permission to make this expense change." } };
  }
  if (error?.code === "PT412") return { ok: false, error: { code: "invalid", message: "Confirm the impact on former members’ balances before deleting." } };
  if (error?.code === "22023") return { ok: false, error: { code: "invalid", message: "Check the cost details and choose active trip members." } };
  if (error?.code === "PT404") return { ok: false, error: { code: "not_found", message: "This expense or linked item is no longer in the trip." } };
  if (error?.code === "PT409") return { ok: false, error: { code: "conflict", message: "The cost changed or this request ID was already used. Review the saved cost in Money." } };
  throw new Error("Expense write outcome is unknown");
}

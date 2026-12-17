import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../supabase/database.types";
import type { SettlementRequest } from "../settlement-request";
import type { Result } from "../types";

export async function writeSupabaseSettlement(client: SupabaseClient<Database>, request: SettlementRequest): Promise<Result<{ id: string }>> {
  const { data, error, status } = await client.rpc("write_settlement", {
    p_trip_id: request.tripId, p_actor_id: request.actorId, p_request_id: request.requestId,
    p_operation: request.operation,
    ...(request.operation === "record"
      ? { p_to_user: request.toUser, p_amount_cents: request.amountCents }
      : { p_settlement_id: request.settlementId }),
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && typeof data === "string") return { ok: true, data: { id: data } };
  if (error?.code === "PGRST202") return { ok: false, error: { code: "unavailable", message: "Payment records are temporarily unavailable." } };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "This profile cannot make that payment change." } };
  }
  if (error?.code === "22023") return { ok: false, error: { code: "invalid", message: "Check the payment amount and recipient." } };
  if (error?.code === "PT409") {
    return { ok: false, error: { code: "conflict", message: "The payment or balance changed, or this payment is already pending. Review the latest history." } };
  }
  throw new Error("Payment write outcome is unknown");
}

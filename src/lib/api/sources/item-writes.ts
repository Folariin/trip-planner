import type { SupabaseClient } from "@supabase/supabase-js";
import { trimName } from "../../displayName";
import type { Database, Json } from "../../supabase/database.types";
import { checkItem, type ItemMutation } from "../item-input";
import type { Result } from "../types";

export async function writeSupabaseItem(client: SupabaseClient<Database>, mutation: ItemMutation): Promise<Result<{ id: string }>> {
  const { item, itemId, revision, requestId, actorId, tripId } = mutation;
  if (item) {
    const invalid = checkItem(item);
    if (invalid) return { ok: false, error: { code: "invalid", message: invalid } };
  }
  const payload: Json | undefined = item ? {
    ...item,
    title: trimName(item.title),
    location: trimName(item.location ?? "") || null,
    notes: trimName(item.notes ?? "") || null,
    url: trimName(item.url ?? "") || null,
    day: item.day || null,
    startTime: item.startTime || null,
  } : undefined;
  const { data, error, status } = await client.rpc("write_itinerary_item", {
    p_trip_id: tripId, p_request_id: requestId, p_actor_id: actorId,
    p_item_id: itemId, p_revision: revision, p_item: payload, p_expected_currency: mutation.expectedCurrency,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!error && data) return { ok: true, data: { id: data } };
  if (status === 429) return { ok: false, error: { code: "rate_limited", message: "Too many attempts. Try again in a moment." } };
  if (error?.code === "PT422") return { ok: false, error: {
    code: "invalid", message: "Check the current trip currency and re-enter the estimate before saving.",
  } };
  if (error?.code === "PT409") return { ok: false, error: { code: "conflict", message: "This item changed. Check the latest version before trying again." } };
  if (status === 401 || status === 403 || error?.code === "42501") {
    return { ok: false, error: { code: "forbidden", message: "Only active trip members can change the plan." } };
  }
  if (error?.code?.startsWith("22") || error?.code === "23514") {
    return { ok: false, error: { code: "invalid", message: "Some item details aren’t valid. Check the form and try again." } };
  }
  throw new Error("Itinerary write outcome is unknown");
}

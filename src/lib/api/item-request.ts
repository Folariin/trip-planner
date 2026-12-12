import type { ItemMutation } from "./item-input";
import type { Result } from "./types";

/** A refusal of a later attempt says nothing about the earlier request. */
export async function attemptItemRequest(
  request: ItemMutation,
  retry: boolean,
  write: (request: ItemMutation) => Promise<Result<{ id: string }>>,
  store: (request: ItemMutation | null) => void,
): Promise<Result<{ id: string }>> {
  store(request);
  const result = await write(request);
  if (result.ok || !retry) store(null);
  return result;
}

export interface PendingItemRequest {
  request: ItemMutation;
  /** Display metadata kept outside the request sent to the RPC. */
  title?: string;
}

export function itemRequestOperation(request: ItemMutation) {
  return request.itemId ? request.item ? "update" : "delete" : "create";
}

export function restorePendingItemRequest(raw: string, tripId: string, actorId: string): PendingItemRequest | null {
  try {
    const stored = JSON.parse(raw) as PendingItemRequest | ItemMutation | null;
    if (!stored) return null;
    const pending = "request" in stored ? stored : { request: stored };
    return pending.request?.tripId === tripId && pending.request.actorId === actorId ? pending : null;
  } catch {
    return null;
  }
}

export function pendingItemLabel({ request, title }: PendingItemRequest): string {
  const itemTitle = (title ?? request.item?.title)?.trim();
  const operation = itemRequestOperation(request);
  const description = operation === "create" ? "Add" : operation === "update" ? "Edit" : "Delete";
  return description + (itemTitle ? ' “' + itemTitle + '”' : " itinerary item");
}

export function pendingItemMessage(canRetry: boolean, busy: boolean): string {
  if (busy) return "Saving this itinerary change…";
  if (!canRetry) {
    return "Your trip access is read-only. Only active trip members can confirm this change. It may already have gone through. You can check the plan or dismiss this local retry.";
  }
  return "This change may already have been saved. Retry the same request to confirm it.";
}

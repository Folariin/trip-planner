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

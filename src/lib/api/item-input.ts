import type { ItemInput, ItemStatus, ItemType } from "./types";

export const ITEM_TYPES = ["stay", "activity", "transport", "food", "other"] as const satisfies readonly ItemType[];
export const ITEM_STATUSES = ["proposed", "planned", "booked"] as const satisfies readonly ItemStatus[];
export const MAX_ESTIMATE_CENTS = 999_999_999_999;

export type ItemMutation = { tripId: string; actorId: string; requestId: string } & (
  | { itemId?: never; revision?: never; item: ItemInput }
  | { itemId: string; revision: number; item: ItemInput | null }
);

/** Kept in sync with the write RPC. Also guards links from rows created before it. */
export function safeItemUrl(value: string | null): string | null {
  if (!value || value.length > 2048 || !/^https?:\/\/[a-z0-9][a-z0-9.-]*(?::\d{1,5})?(?:[/?#][^\s\\]*)?$/i.test(value)) return null;
  try {
    return new URL(value).href;
  } catch {
    return null;
  }
}

export function checkItem(input: ItemInput): string | null {
  if (!input.title.trim() || [...input.title.trim()].length > 200) return "Enter a title of up to 200 characters.";
  if (!ITEM_TYPES.includes(input.type) || !ITEM_STATUSES.includes(input.status)) return "Choose an item type and status.";
  if (input.day) {
    const time = new Date(input.day + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day) || input.day.startsWith("0000") ||
      !Number.isFinite(time.getTime()) || time.toISOString().slice(0, 10) !== input.day) return "Enter a valid date.";
  }
  if (input.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime)) return "Enter a valid time.";
  if (input.location && [...input.location.trim()].length > 300) return "Keep the location to 300 characters.";
  if (input.notes && [...input.notes.trim()].length > 4000) return "Keep the notes to 4,000 characters.";
  if (input.url?.trim() && !safeItemUrl(input.url.trim())) return "Enter a valid link starting with http:// or https://.";
  if (input.estimatedCents != null && (!Number.isInteger(input.estimatedCents) ||
    input.estimatedCents < 0 || input.estimatedCents > MAX_ESTIMATE_CENTS)) return "Enter a valid estimated cost.";
  return null;
}

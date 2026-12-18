import { trimName } from "../displayName";
import type { ItemInput, ItemStatus, ItemType } from "./types";

export const ITEM_TYPES = ["stay", "activity", "transport", "food", "other"] as const satisfies readonly ItemType[];
export const ITEM_STATUSES = ["proposed", "planned", "booked"] as const satisfies readonly ItemStatus[];
export const MAX_ESTIMATE_CENTS = 999_999_999_999;

export type ItemMutation = { tripId: string; actorId: string; requestId: string; expectedCurrency?: string } & (
  | { itemId?: never; revision?: never; item: ItemInput }
  | { itemId: string; revision: number; item: ItemInput | null }
);

/** Kept in sync with the write RPC. Also guards links from rows created before it. */
export function safeItemUrl(value: string | null): string | null {
  if (!value || value.length > 2048) return null;
  const parts = /^https?:\/\/([a-z0-9.-]+)(?::([0-9]{1,5}))?((?:[/?#](?:[-a-z0-9._~!$&'()*+,;=:@/?#]|%[0-9a-f]{2})*)?)$/i.exec(value);
  if (!parts || parts[0] !== value) return null;
  const [, host, port] = parts;
  const labels = host.split(".");
  if (host.length > 253 || !/^[a-z]/i.test(labels.at(-1) ?? "") ||
      labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label) || /^xn--/i.test(label)) ||
      (port !== undefined && Number(port) > 65535)) return null;
  return value;
}

export function checkItem(input: ItemInput): string | null {
  const title = trimName(input.title);
  if (!title || [...title].length > 200) return "Enter a title of up to 200 characters.";
  if (!ITEM_TYPES.includes(input.type) || !ITEM_STATUSES.includes(input.status)) return "Choose an item type and status.";
  if (input.day) {
    const time = new Date(input.day + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day) || input.day.startsWith("0000") ||
      !Number.isFinite(time.getTime()) || time.toISOString().slice(0, 10) !== input.day) return "Enter a valid date.";
  }
  if (input.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime)) return "Enter a valid time.";
  if (input.location && [...trimName(input.location)].length > 300) return "Keep the location to 300 characters.";
  if (input.notes && [...trimName(input.notes)].length > 4000) return "Keep the notes to 4,000 characters.";
  const url = trimName(input.url ?? "");
  if (url && !safeItemUrl(url)) return "Enter a valid link starting with http:// or https://.";
  if (input.estimatedCents != null && (!Number.isInteger(input.estimatedCents) ||
    input.estimatedCents < 0 || input.estimatedCents > MAX_ESTIMATE_CENTS)) return "Enter a valid estimated cost.";
  return null;
}

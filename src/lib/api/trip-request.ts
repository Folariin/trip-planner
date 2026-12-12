import { isTripId, validateTrip } from "./trip-input";
import type { NewTrip } from "./types";

export interface TripCreationRequest {
  id: string;
  draft: NewTrip;
}

const STORAGE_KEY = "trip-planner:create-trip";
const CHANGE_EVENT = "trip-planner:trip-request-changed";
let memory: string | null = null;
let storageUnavailable = false;

export function encodeTripRequest({ id, draft }: TripCreationRequest): string {
  // Keep the shape used in the original preview of PR D so existing requests can recover.
  return JSON.stringify({ id, payload: JSON.stringify(draft) });
}

function isDraft(value: unknown): value is NewTrip {
  if (!value || typeof value !== "object" || !("name" in value) || !("currency" in value)) return false;
  return typeof value.name === "string" && typeof value.currency === "string" &&
    ["destination", "startDate", "endDate"].every((key) =>
      !(key in value) || typeof (value as Record<string, unknown>)[key] === "string");
}

export function decodeTripRequest(raw: string | null): TripCreationRequest | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    if (typeof saved?.id !== "string" || !isTripId(saved.id) || typeof saved.payload !== "string") return null;
    const draft: unknown = JSON.parse(saved.payload);
    if (!isDraft(draft)) return null;
    const checked = validateTrip(draft);
    if (checked.nameError || checked.dateError || checked.currencyError) return null;
    return { id: saved.id, draft };
  } catch {
    return null;
  }
}

export function tripRequestSnapshot(): string | null {
  if (storageUnavailable) return memory;
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return memory;
  }
}

export const emptyTripRequestSnapshot = () => null;

export function subscribeToTripRequest(notify: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, notify);
  return () => window.removeEventListener(CHANGE_EVENT, notify);
}

export function saveTripRequest(request: TripCreationRequest | null): void {
  memory = request ? encodeTripRequest(request) : null;
  try {
    if (memory === null) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, memory);
    storageUnavailable = false;
  } catch {
    // The open form can still retry while storage is unavailable.
    storageUnavailable = true;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

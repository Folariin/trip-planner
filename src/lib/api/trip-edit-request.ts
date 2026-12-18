import { isTripId } from "./trip-input";
import type { NewTrip } from "./types";

export type TripEditRequest = {
  tripId: string;
  actorId: string;
  requestId: string;
  revision: number;
  input: NewTrip;
};

export function restoreTripEdit(raw: string, tripId: string, actorId: string): TripEditRequest | null {
  try {
    const request = JSON.parse(raw);
    const input = request?.input;
    if (request?.tripId === tripId && request.actorId === actorId
        && typeof request.requestId === "string" && isTripId(request.requestId)
        && Number.isSafeInteger(request.revision) && request.revision > 0
        && typeof input?.name === "string" && typeof input.currency === "string"
        && [input.destination, input.startDate, input.endDate].every((field) =>
          field === undefined || typeof field === "string")) return request;
  } catch {
    // Ignore malformed data from browser storage.
  }
  return null;
}

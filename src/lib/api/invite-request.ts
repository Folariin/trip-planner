import { isTripId } from "./trip-input";

export type InviteRotation = { tripId: string; actorId: string; requestId: string; revision: number };

export function restoreInviteRotation(raw: string, tripId: string, actorId: string): InviteRotation | null {
  try {
    const request = JSON.parse(raw);
    if (request?.tripId === tripId && request.actorId === actorId
        && typeof request.requestId === "string" && isTripId(request.requestId)
        && Number.isSafeInteger(request.revision) && request.revision > 0) return request;
  } catch {
    // Ignore invalid browser storage.
  }
  return null;
}

export function restoreJoinReceipt(raw: string | null, actorId: string | null) {
  try {
    const request = JSON.parse(raw ?? "null");
    if (actorId && isTripId(actorId) && typeof request?.requestId === "string" && isTripId(request.requestId)
        && (request.name === undefined || typeof request.name === "string")) {
      return { actorId, requestId: request.requestId as string, name: request.name as string | undefined };
    }
  } catch {
    // Ignore invalid browser storage.
  }
  return null;
}

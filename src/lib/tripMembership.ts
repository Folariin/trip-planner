import type { MemberRole } from "./api/types";

export type MembershipRequest = {
  tripId: string;
  actorId: string;
  requestId: string;
  revision: number;
} & ({ targetUser: string; role: MemberRole } | { targetUser?: undefined; role?: undefined });

export function restoreMembership(raw: string, tripId: string, actorId: string): MembershipRequest | null {
  try {
    const request = JSON.parse(raw) as MembershipRequest | null;
    if (!request || request.tripId !== tripId || request.actorId !== actorId
      || typeof request.requestId !== "string" || !Number.isInteger(request.revision) || request.revision < 1) return null;
    if (request.targetUser === undefined && request.role === undefined) return request;
    return typeof request.targetUser === "string" && (request.role === "member" || request.role === "organizer") ? request : null;
  } catch { return null; }
}

import { parseToCents } from "../money";

export const MAX_SETTLEMENT_CENTS = 99_999_999;

type Identity = { tripId: string; actorId: string; requestId: string };
export type SettlementRequest = Identity & (
  | { operation: "record"; toUser: string; amountCents: number }
  | { operation: "confirm" | "cancel"; settlementId: string }
);

export function paymentAmount(input: string, maximum: number): number | null {
  const cents = parseToCents(input);
  return cents !== null && cents > 0 && cents <= Math.min(maximum, MAX_SETTLEMENT_CENTS) ? cents : null;
}

const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export function restoreSettlementRequest(raw: string, tripId: string, actorId: string): SettlementRequest | null {
  try {
    const request = JSON.parse(raw) as SettlementRequest | null;
    if (!request || request.tripId !== tripId || request.actorId !== actorId || !uuid(request.requestId)) return null;
    if (request.operation === "record") {
      return uuid(request.toUser) && request.toUser !== actorId && Number.isInteger(request.amountCents)
        && request.amountCents > 0 && request.amountCents <= MAX_SETTLEMENT_CENTS ? request : null;
    }
    return (request.operation === "confirm" || request.operation === "cancel") && uuid(request.settlementId) ? request : null;
  } catch {
    return null;
  }
}

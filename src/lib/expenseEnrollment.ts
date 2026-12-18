import type { Member, TripExpense } from "./api/types";
import { splitEvenly, type Expense } from "./balances";

/** Match the database UUID tie-break and preserve earlier remainder priority. */
function orderedShares(expense: Expense) {
  return [...expense.shares].sort((a, b) => b.shareCents - a.shareCents
    || (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0));
}

export function previewEnrollment(expense: Expense, memberId: string, remove: boolean) {
  const ordered = orderedShares(expense);
  const included = ordered.some((share) => share.memberId === memberId);
  if (remove ? !included || ordered.length < 2 : included || !ordered.length) return null;
  const ids = ordered.filter((share) => share.memberId !== memberId).map((share) => share.memberId);
  const after = splitEvenly(expense.amountCents, remove ? ids : [...ids, memberId]);
  const afterByMember = shareMap(after);
  if (!remove && ordered.some((share) => afterByMember[share.memberId] > share.shareCents)) return null;
  return after;
}

export function shareMap(shares: Expense["shares"]): Record<string, number> {
  return Object.fromEntries(shares.map(({memberId, shareCents}) => [memberId, shareCents]));
}

export const MAX_ENROLLMENT_BATCH = 20;
export type EnrollmentChange = { expenseId: string; revision: number; shares: Record<string, number> };
export type EnrollmentRequest = {
  tripId: string; actorId: string; requestId: string; changes: EnrollmentChange[]; removeUser?: string;
};

export function restoreEnrollment(raw: string, tripId: string, actorId: string): EnrollmentRequest | null {
  try {
    const request = JSON.parse(raw) as EnrollmentRequest | null;
    if (request?.tripId !== tripId || request.actorId !== actorId || typeof request.requestId !== "string"
        || !Array.isArray(request.changes) || request.changes.length < 1 || request.changes.length > MAX_ENROLLMENT_BATCH) return null;
    if (request.removeUser !== undefined && (typeof request.removeUser !== "string" || request.changes.length !== 1)) return null;
    for (const change of request.changes) {
      if (typeof change?.expenseId !== "string" || !Number.isInteger(change.revision) || change.revision < 1
        || !change.shares || Array.isArray(change.shares) || typeof change.shares !== "object"
        || Object.values(change.shares).some((cents) => !Number.isSafeInteger(cents) || cents < 0)) return null;
    }
    return request;
  } catch { return null; }
}

export function canRemoveShare(expense: TripExpense, viewer: Member, active: ReadonlySet<string>, target: string): boolean {
  return viewer.status === "active" && (viewer.role === "organizer" || viewer.id === expense.paidBy)
    && expense.splitType === "equal" && expense.revision !== undefined
    && expense.shares.length > 1 && expense.shares.some((share) => share.memberId === target)
    && expense.shares.every((share) => active.has(share.memberId));
}

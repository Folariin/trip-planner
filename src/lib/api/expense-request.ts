import { parseToCents } from "../money";
import type { Trip, TripExpense } from "./types";
import { participantsFor, type Participation } from "../budget";

export const MAX_EXPENSE_CENTS = 99_999_999;
export const MAX_EXPENSE_TITLE = 120;

export interface ExpenseRequest {
  tripId: string;
  actorId: string;
  requestId: string;
  title: string;
  amountCents: number;
  expectedCurrency?: string;
  paidBy: string;
  memberIds: string[];
  itemId: string | null;
  operation?: "update" | "delete";
  expenseId?: string;
  confirmFormerBalances?: boolean;
  revision?: number;
  customShares?: { user_id: string; share_cents: number }[];
}

export function expenseTitle(value: string): string {
  return value.replace(/^[\p{White_Space}\uFEFF]+|[\p{White_Space}\uFEFF]+$/gu, "");
}

// Keep these invisible-only ranges aligned with create_expense().
export function validExpenseTitle(title: string): boolean {
  const normalized = expenseTitle(title);
  return [...normalized].length <= MAX_EXPENSE_TITLE
    && !normalized.includes("\u0000")
    && /[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F-\u1160\u1680\u17B4-\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/u.test(normalized);
}

export function validExpense(input: Pick<ExpenseRequest, "title" | "amountCents" | "paidBy" | "memberIds">): boolean {
  return validExpenseTitle(input.title) && validExpenseDetails(input);
}

function validExpenseDetails(input: Pick<ExpenseRequest, "amountCents" | "paidBy" | "memberIds">): boolean {
  return Number.isInteger(input.amountCents)
    && input.amountCents > 0 && input.amountCents <= MAX_EXPENSE_CENTS
    && !!input.paidBy && input.memberIds.length > 0 && new Set(input.memberIds).size === input.memberIds.length;
}

export function defaultExpenseMembers(item: Participation | null, activeIds: string[]): string[] {
  return item ? participantsFor(item, new Set(activeIds)) : activeIds;
}

export function restoreExpenseRequest(raw: string, tripId: string, actorId: string): ExpenseRequest | null {
  try {
    const request = JSON.parse(raw) as ExpenseRequest;
    if (request?.operation !== undefined && (
      !["update", "delete"].includes(request.operation) || typeof request.expenseId !== "string"
      || !Number.isInteger(request.revision) || (request.revision ?? 0) < 1
    )) return null;
    if (request?.tripId === tripId && request.actorId === actorId && typeof request.requestId === "string"
      && (request.expectedCurrency === undefined || typeof request.expectedCurrency === "string")
      && typeof request.title === "string" && typeof request.paidBy === "string" && Array.isArray(request.memberIds)
      && request.memberIds.every((member) => typeof member === "string")
      && (request.itemId === null || typeof request.itemId === "string")
      && (request.operation === "delete" || ([...expenseTitle(request.title)].length > 0
        && [...expenseTitle(request.title)].length <= MAX_EXPENSE_TITLE && validExpenseDetails(request)))) return request;
  } catch { /* Invalid local storage is not a request. */ }
  return null;
}

/** A refreshed roster is advisory. Only an explicit review may remove a selection. */
export function expenseRoster(paidBy: string, selected: string[], active: string[]) {
  const eligible = new Set(active);
  const unavailableMembers = selected.filter((id) => !eligible.has(id));
  const unavailablePayer = !!paidBy && !eligible.has(paidBy);
  return {
    unavailableMembers,
    unavailablePayer,
    needsReview: unavailablePayer || unavailableMembers.length > 0,
    eligibleSelection: active.filter((id) => selected.includes(id)),
  };
}

export function canManageExpense(trip: Trip, viewer: string, expense: TripExpense): boolean {
  const member = trip.members.find((person) => person.id === viewer);
  return member?.status === "active"
    && (member.role === "organizer" || expense.paidBy === viewer || expense.createdBy === viewer);
}

export function customExpenseShares(selected: string[], amounts: Record<string, string>) {
  const parsed = selected.map((user_id) => ({ user_id, share_cents: parseToCents(amounts[user_id] ?? "") }));
  const shares = parsed.filter((share): share is { user_id: string; share_cents: number } =>
    share.share_cents !== null && share.share_cents >= 0 && share.share_cents <= MAX_EXPENSE_CENTS);
  return {
    shares,
    valid: selected.length > 0 && shares.length === selected.length && new Set(selected).size === selected.length,
    allocated: shares.reduce((total, share) => total + share.share_cents, 0),
  };
}

/**
 * Late-joiner catch-up: what a new member already owes, what they can add
 * themselves to, and what the payer has to change by hand.
 *
 * Rules for the read-only preview:
 * - Existing shares are obligations. They're always shown and always counted;
 *   the catch-up flow can't remove them (only the payer or organizer can).
 * - Eligible equal splits the person isn't in may be previewed. The shares come
 *   from addMemberToEqualSplit(), the same engine used everywhere else.
 * - Custom splits can't be self-joined, and their amounts aren't guessed.
 *   They're listed so the person knows to ask the payer.
 * All amounts are integer cents.
 */
import { addMemberToEqualSplit, assertValidExpense, shareOf, type Expense, type MemberId } from "./balances";
import { estimateShares, participantsFor, type BudgetItem } from "./budget";

export interface CatchUpExpense extends Expense {
  splitType: "equal" | "custom";
}

export interface CentsRange {
  min: number;
  max: number;
}

export type CatchUpEntry =
  | { kind: "existing"; expenseId: string; myShareCents: number }
  | {
      kind: "joinable";
      expenseId: string;
      /** My share if I join. */
      myShareCents: number;
      /** What the others pay now, and what they'd pay with me in (can differ by a cent between people). */
      othersBefore: CentsRange;
      othersAfter: CentsRange;
      /** The full split if I join; adds up to the expense amount. */
      sharesIfJoined: { memberId: MemberId; shareCents: number }[];
    }
  | { kind: "custom"; expenseId: string }
  | { kind: "unavailable"; expenseId: string; reason: "former-viewer" | "former-participant" };

const range = (values: number[]): CentsRange => ({ min: Math.min(...values), max: Math.max(...values) });

export function planCatchUp(expenses: CatchUpExpense[], me: MemberId, active?: ReadonlySet<MemberId>): CatchUpEntry[] {
  return expenses.map((e) => {
    assertValidExpense(e);
    const mine = e.shares.find((s) => s.memberId === me);
    if (mine) return { kind: "existing", expenseId: e.id, myShareCents: mine.shareCents };
    if (e.splitType === "custom") return { kind: "custom", expenseId: e.id };

    if (active && !active.has(me)) return { kind: "unavailable", expenseId: e.id, reason: "former-viewer" };
    if (active && e.shares.some((share) => !active.has(share.memberId))) {
      return { kind: "unavailable", expenseId: e.id, reason: "former-participant" };
    }
    // Keep remainder priority with the existing shares. The new member is appended.
    const ordered = active ? [...e.shares].sort((a, b) => b.shareCents - a.shareCents
      || (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0)) : e.shares;
    const joined = addMemberToEqualSplit({ ...e, shares: ordered }, me);
    const myShare = joined.shares.find((s) => s.memberId === me)!.shareCents;
    return {
      kind: "joinable",
      expenseId: e.id,
      myShareCents: myShare,
      othersBefore: range(e.shares.map((s) => s.shareCents)),
      othersAfter: range(joined.shares.filter((s) => s.memberId !== me).map((s) => s.shareCents)),
      sharesIfJoined: joined.shares,
    };
  });
}

export interface CatchUpTotals {
  /** Shares I already have; never removed by the catch-up flow. */
  existingCents: number;
  /** Shares of equal splits I've chosen to join. */
  selectedCents: number;
  /** existingCents + selectedCents */
  totalCents: number;
  /** Custom splits I'm not in: the payer has to adjust these. */
  needsPayerCount: number;
  /** Ids to send to joinExpenses(). Only joinable entries, never existing or custom ones. */
  toJoin: string[];
}

export function catchUpTotals(entries: CatchUpEntry[], selected: ReadonlySet<string>): CatchUpTotals {
  let existingCents = 0;
  let selectedCents = 0;
  let needsPayerCount = 0;
  const toJoin: string[] = [];
  for (const e of entries) {
    if (e.kind === "existing") existingCents += e.myShareCents;
    else if (e.kind === "custom") needsPayerCount++;
    else if (e.kind === "joinable" && selected.has(e.expenseId)) {
      selectedCents += e.myShareCents;
      toJoin.push(e.expenseId);
    }
  }
  return { existingCents, selectedCents, totalCents: existingCents + selectedCents, needsPayerCount, toJoin };
}

export const hasCatchUpContent = (items: readonly unknown[], expenses: readonly unknown[]) =>
  items.length > 0 || expenses.length > 0;

export function appliesToItem(item: BudgetItem, active: ReadonlySet<MemberId>, me: MemberId, linked: Expense[]): boolean {
  return participantsFor(item, active).includes(me) || linked.some((expense) => shareOf(expense, me) !== null);
}

export function activityGroups<T extends BudgetItem>(items: T[], active: ReadonlySet<MemberId>, me: MemberId) {
  const describe = (item: T) => {
    const shares = estimateShares(item.estimatedCents, participantsFor(item, active));
    return { item, shares, mine: shares.find((share) => share.memberId === me)?.shareCents };
  };
  const groups: Record<BudgetItem["status"], ReturnType<typeof describe>[]> = { booked: [], planned: [], proposed: [] };
  for (const item of items) groups[item.status].push(describe(item));
  return groups;
}

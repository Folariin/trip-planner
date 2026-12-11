/**
 * Late-joiner catch-up: what a new member already owes, what they can add
 * themselves to, and what the payer has to change by hand.
 *
 * Rules (match join_expense() in the database):
 * - Existing shares are obligations. They're always shown and always counted;
 *   the catch-up flow can't remove them (only the payer or organizer can).
 * - Equal splits the person isn't in can be self-joined. The new shares come
 *   from addMemberToEqualSplit(), the same engine used everywhere else.
 * - Custom splits can't be self-joined, and their amounts aren't guessed.
 *   They're listed so the person knows to ask the payer.
 * All amounts are integer cents.
 */
import { addMemberToEqualSplit, assertValidExpense, type Expense, type MemberId } from "./balances";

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
  | { kind: "custom"; expenseId: string };

const range = (values: number[]): CentsRange => ({ min: Math.min(...values), max: Math.max(...values) });

export function planCatchUp(expenses: CatchUpExpense[], me: MemberId): CatchUpEntry[] {
  return expenses.map((e) => {
    assertValidExpense(e);
    const mine = e.shares.find((s) => s.memberId === me);
    if (mine) return { kind: "existing", expenseId: e.id, myShareCents: mine.shareCents };
    if (e.splitType === "custom") return { kind: "custom", expenseId: e.id };

    const joined = addMemberToEqualSplit(e, me);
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
    else if (selected.has(e.expenseId)) {
      selectedCents += e.myShareCents;
      toJoin.push(e.expenseId);
    }
  }
  return { existingCents, selectedCents, totalCents: existingCents + selectedCents, needsPayerCount, toJoin };
}

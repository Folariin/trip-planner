/**
 * Cost splitting and settle-up logic. Pure functions, no database or UI,
 * so they're easy to test. All amounts are integer cents.
 */

export type MemberId = string;

export interface Expense {
  id: string;
  amountCents: number;
  paidBy: MemberId;
  /** Each person's share. Must add up to amountCents. */
  shares: { memberId: MemberId; shareCents: number }[];
}

export interface Settlement {
  from: MemberId;
  to: MemberId;
  amountCents: number;
}

export interface Balance {
  memberId: MemberId;
  /** Total this person paid for the group. */
  paidCents: number;
  /** Total of this person's shares. */
  shareCents: number;
  /** Positive: the group owes them. Negative: they owe the group. */
  netCents: number;
}

/**
 * Split a total equally. Leftover cents go one each to the first people,
 * so the shares always add up exactly to the total.
 *
 * splitEvenly(1000, ["a", "b", "c"]) → a: 334, b: 333, c: 333
 */
export function splitEvenly(
  totalCents: number,
  memberIds: MemberId[],
): { memberId: MemberId; shareCents: number }[] {
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new Error("totalCents must be a non-negative integer");
  }
  if (memberIds.length === 0) {
    throw new Error("Split needs at least one person");
  }
  if (new Set(memberIds).size !== memberIds.length) {
    throw new Error("Each person can only appear once in a split");
  }

  const base = Math.floor(totalCents / memberIds.length);
  const remainder = totalCents % memberIds.length;
  return memberIds.map((memberId, i) => ({
    memberId,
    shareCents: base + (i < remainder ? 1 : 0),
  }));
}

/** Throws if an expense's shares don't add up to its amount. */
export function assertValidExpense(expense: Expense): void {
  const sum = expense.shares.reduce((total, s) => total + s.shareCents, 0);
  if (sum !== expense.amountCents) {
    throw new Error(
      `Shares for expense ${expense.id} add up to ${sum}, expected ${expense.amountCents}`,
    );
  }
}

/**
 * Add a person to an existing equal-split expense (e.g. a late joiner)
 * and recalculate everyone's share.
 */
export function addMemberToEqualSplit(expense: Expense, memberId: MemberId): Expense {
  const memberIds = expense.shares.map((s) => s.memberId);
  if (memberIds.includes(memberId)) return expense;
  return {
    ...expense,
    shares: splitEvenly(expense.amountCents, [...memberIds, memberId]),
  };
}

/**
 * Work out what each member paid, what their share is, and their net balance.
 * Settlements already made count as the payer paying and the receiver being paid back.
 */
export function computeBalances(
  memberIds: MemberId[],
  expenses: Expense[],
  settlements: Settlement[] = [],
): Balance[] {
  const balances = new Map<MemberId, Balance>(
    memberIds.map((id) => [id, { memberId: id, paidCents: 0, shareCents: 0, netCents: 0 }]),
  );

  const get = (id: MemberId): Balance => {
    let b = balances.get(id);
    if (!b) {
      // Someone who left the trip but still has costs: keep them in the totals.
      b = { memberId: id, paidCents: 0, shareCents: 0, netCents: 0 };
      balances.set(id, b);
    }
    return b;
  };

  for (const expense of expenses) {
    assertValidExpense(expense);
    get(expense.paidBy).paidCents += expense.amountCents;
    for (const share of expense.shares) {
      get(share.memberId).shareCents += share.shareCents;
    }
  }

  for (const b of balances.values()) {
    b.netCents = b.paidCents - b.shareCents;
  }

  for (const s of settlements) {
    get(s.from).netCents += s.amountCents;
    get(s.to).netCents -= s.amountCents;
  }

  return [...balances.values()];
}

/**
 * Turn balances into a short list of payments that brings everyone to zero.
 * Greedy: the person who owes the most pays the person owed the most, repeat.
 * Uses at most (number of people - 1) payments.
 */
export function settleUp(balances: Balance[]): Settlement[] {
  const total = balances.reduce((sum, b) => sum + b.netCents, 0);
  if (total !== 0) {
    throw new Error(`Balances must add up to zero, got ${total}`);
  }

  const debtors = balances
    .filter((b) => b.netCents < 0)
    .map((b) => ({ id: b.memberId, amount: -b.netCents }))
    .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  const creditors = balances
    .filter((b) => b.netCents > 0)
    .map((b) => ({ id: b.memberId, amount: b.netCents }))
    .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

  const payments: Settlement[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].amount, creditors[c].amount);
    payments.push({ from: debtors[d].id, to: creditors[c].id, amountCents: amount });
    debtors[d].amount -= amount;
    creditors[c].amount -= amount;
    if (debtors[d].amount === 0) d++;
    if (creditors[c].amount === 0) c++;
  }
  return payments;
}

/**
 * Suggested payments that take payments already sent, but not yet confirmed,
 * into account, so nobody is told to pay the same debt twice.
 *
 * `confirmedBalances` should come from computeBalances() with confirmed
 * settlements only; `pending` are the unconfirmed ones. Pending payments are
 * treated as if they'll be confirmed. If someone has sent more than they owed,
 * the suggestion is for the receiver to pay the difference back.
 */
export function settleUpWithPending(confirmedBalances: Balance[], pending: Settlement[]): Settlement[] {
  const adjusted = new Map(confirmedBalances.map((b) => [b.memberId, { ...b }]));
  for (const p of pending) {
    const from = adjusted.get(p.from);
    const to = adjusted.get(p.to);
    if (!from || !to) throw new Error(`Pending payment between unknown members ${p.from} → ${p.to}`);
    if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) throw new Error("Payments must be a positive number of cents");
    from.netCents += p.amountCents;
    to.netCents -= p.amountCents;
  }
  return settleUp([...adjusted.values()]);
}


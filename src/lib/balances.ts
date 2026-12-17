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

function byAmountThenId(a: { id: MemberId; amount: number }, b: { id: MemberId; amount: number }): number {
  return b.amount - a.amount || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Read-only view of the ledger. Unconfirmed transfers are visible separately. */
export function summarizeBalances<T extends Settlement & { confirmedAt: string | null; cancelledAt?: string | null }>(
  memberIds: MemberId[], expenses: Expense[], settlements: T[],
) {
  const balances = computeBalances(memberIds, expenses, settlements.filter((payment) => payment.confirmedAt !== null));
  const pending = settlements.filter((payment) => payment.confirmedAt === null && !payment.cancelledAt);
  return {
    balances,
    payments: settleUpWithPending(balances, pending),
    pending,
  };
}

/**
 * Turn balances into a short list of payments that brings everyone to zero.
 * Greedy: match the initially largest debts and credits first, breaking ties by member ID.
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
    .sort(byAmountThenId);
  const creditors = balances
    .filter((b) => b.netCents > 0)
    .map((b) => ({ id: b.memberId, amount: b.netCents }))
    .sort(byAmountThenId);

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
 * This person's share of an expense: a number of cents (which can be 0) if
 * they're in the split, or null if they're not in it at all.
 */
export function shareOf(expense: Expense, memberId: MemberId): number | null {
  return expense.shares.find((s) => s.memberId === memberId)?.shareCents ?? null;
}

/**
 * Suggested payments that don't ask anyone to pay twice, without acting on
 * money nobody has confirmed receiving.
 *
 * Suggestions are worked out from confirmed balances only (settleUp). A pending
 * payment then only reduces its *sender's* own suggestions: first those to the
 * same person, then any others, never by more than the sender confirmed owes.
 * So a pending payment never:
 * - creates or increases a suggestion for anyone,
 * - asks the receiver to pay anything back (even if it's an overpayment),
 * - moves or changes a third person's suggestions.
 * Once the receiver confirms it, it moves into confirmedBalances and everything
 * is recalculated from there.
 */
export function settleUpWithPending(confirmedBalances: Balance[], pending: Settlement[]): Settlement[] {
  const owes = new Map(confirmedBalances.map((b) => [b.memberId, Math.max(0, -b.netCents)]));
  const bySender = new Map<MemberId, Settlement[]>();
  for (const p of pending) {
    if (!owes.has(p.from) || !owes.has(p.to)) throw new Error(`Pending payment between unknown members ${p.from} → ${p.to}`);
    if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) throw new Error("Payments must be a positive number of cents");
    bySender.set(p.from, [...(bySender.get(p.from) ?? []), p]);
  }

  const suggestions = settleUp(confirmedBalances).map((s) => ({ ...s }));

  for (const [sender, sent] of bySender) {
    let covered = Math.min(sent.reduce((t, p) => t + p.amountCents, 0), owes.get(sender)!);
    const sentTo = new Map<MemberId, number>();
    for (const p of sent) sentTo.set(p.to, (sentTo.get(p.to) ?? 0) + p.amountCents);
    const mine = suggestions.filter((s) => s.from === sender);

    // Same receiver first, then the sender's other suggestions.
    for (const s of mine) {
      const take = Math.min(s.amountCents, sentTo.get(s.to) ?? 0, covered);
      s.amountCents -= take;
      sentTo.set(s.to, (sentTo.get(s.to) ?? 0) - take);
      covered -= take;
    }
    for (const s of mine) {
      const take = Math.min(s.amountCents, covered);
      s.amountCents -= take;
      covered -= take;
    }
  }

  return suggestions.filter((s) => s.amountCents > 0);
}

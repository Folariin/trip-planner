/**
 * Trip budget: what the trip is expected to cost, what has been spent,
 * and what one person should expect to pay. Pure functions, all in cents.
 *
 * Rules:
 * - An item with recorded expenses counts at its actual cost; its estimate is ignored.
 * - An item with no expenses counts at its estimate, split between its participants
 *   (or everyone active in the trip if it has no participants listed).
 * - An estimate of 0 means the item is free. An estimate of null means nobody has
 *   estimated it yet; planned and booked ones are counted in unestimatedCount so
 *   screens can say the total is incomplete.
 * - Proposed items are not part of the estimate yet; they're totalled separately.
 * - Expenses not linked to an item (groceries, gas) count as spent.
 */
import { splitEvenly, type Expense, type MemberId } from "./balances";

export type ItemStatus = "proposed" | "planned" | "booked";

export interface BudgetItem {
  id: string;
  status: ItemStatus;
  estimatedCents: number | null;
  /** Empty means everyone in the trip. */
  participantIds: MemberId[];
}

export interface BudgetExpense extends Expense {
  itemId: string | null;
}

export interface TripBudget {
  /** Planned and booked items at their estimate or actual cost, plus unlinked expenses. */
  estimatedTotalCents: number;
  /** Money actually paid so far. */
  spentCents: number;
  /** Proposed items with an estimate, not yet in the total. */
  proposedCents: number;
  /** spentCents as a share of estimatedTotalCents, 0–100. */
  percentSpent: number;
  /** This person's expected share of estimatedTotalCents. */
  myEstimateCents: number;
  /** This person's share of what has actually been spent. */
  mySpentShareCents: number;
  /** Planned or booked items with no estimate and no expense: the total is missing these. */
  unestimatedCount: number;
}

export function computeBudget(
  me: MemberId,
  activeMemberIds: MemberId[],
  items: BudgetItem[],
  expenses: BudgetExpense[],
): TripBudget {
  const expensesByItem = new Map<string, BudgetExpense[]>();
  let spentCents = 0;
  let mySpentShareCents = 0;
  let estimatedTotalCents = 0;
  let myEstimateCents = 0;
  let proposedCents = 0;
  let unestimatedCount = 0;

  for (const e of expenses) {
    spentCents += e.amountCents;
    mySpentShareCents += e.shares.find((s) => s.memberId === me)?.shareCents ?? 0;
    if (e.itemId) {
      expensesByItem.set(e.itemId, [...(expensesByItem.get(e.itemId) ?? []), e]);
    } else {
      estimatedTotalCents += e.amountCents;
      myEstimateCents += e.shares.find((s) => s.memberId === me)?.shareCents ?? 0;
    }
  }

  const itemIds = new Set(items.map((i) => i.id));
  for (const [itemId, linked] of expensesByItem) {
    // Expenses whose item isn't in the list still count; treat them like unlinked ones.
    if (!itemIds.has(itemId)) {
      for (const e of linked) {
        estimatedTotalCents += e.amountCents;
        myEstimateCents += e.shares.find((s) => s.memberId === me)?.shareCents ?? 0;
      }
    }
  }

  for (const item of items) {
    const linked = expensesByItem.get(item.id);
    if (linked) {
      // Real money beats the estimate, whatever the item's status.
      for (const e of linked) {
        estimatedTotalCents += e.amountCents;
        myEstimateCents += e.shares.find((s) => s.memberId === me)?.shareCents ?? 0;
      }
      continue;
    }
    if (item.estimatedCents === null) {
      if (item.status !== "proposed") unestimatedCount++;
      continue;
    }
    if (item.estimatedCents === 0) continue; // free
    if (item.status === "proposed") {
      proposedCents += item.estimatedCents;
      continue;
    }
    estimatedTotalCents += item.estimatedCents;
    const people = item.participantIds.length > 0 ? item.participantIds : activeMemberIds;
    if (people.includes(me)) {
      myEstimateCents += splitEvenly(item.estimatedCents, people).find((s) => s.memberId === me)!.shareCents;
    }
  }

  return {
    estimatedTotalCents,
    spentCents,
    proposedCents,
    percentSpent: estimatedTotalCents === 0 ? 0 : Math.round((spentCents / estimatedTotalCents) * 100),
    myEstimateCents,
    mySpentShareCents,
    unestimatedCount,
  };
}

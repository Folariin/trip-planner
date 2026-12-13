/** Trip forecast and recorded spending, using the existing integer-cent split engine. */
import { splitEvenly, type Expense, type MemberId } from "./balances";

export type ItemStatus = "proposed" | "planned" | "booked";

export interface Participation {
  participantIds: MemberId[];
  /** Explicit for live items. Older demo items used an empty list to mean Everyone. */
  everyoneParticipates?: boolean;
}

export function isEveryone(item: Participation): boolean {
  return item.everyoneParticipates ?? item.participantIds.length === 0;
}

export function participantsFor(item: Participation, active: ReadonlySet<MemberId>): MemberId[] {
  if (isEveryone(item)) return [...active];
  const selected = new Set(item.participantIds);
  return [...active].filter((id) => selected.has(id));
}

export interface BudgetItem extends Participation {
  id: string;
  status: ItemStatus;
  estimatedCents: number | null;
}

/** Shared by Plan and group forecasts so remainder cents go to the same people. */
export function estimateShares(estimatedCents: number | null, people: MemberId[]) {
  return estimatedCents === null || people.length === 0 ? [] : splitEvenly(estimatedCents, people);
}

export interface BudgetExpense extends Expense {
  itemId: string | null;
}

export interface TripBudget {
  /** Planned and booked estimates plus recorded actual costs. */
  estimatedTotalCents: number;
  spentCents: number;
  proposedCents: number;
  percentSpent: number;
  myEstimateCents: number;
  mySpentShareCents: number;
  /** Forecast for each member, including their existing obligations. */
  estimateByMember: ReadonlyMap<MemberId, number>;
  /** Group estimates for selected items with nobody participating. */
  unallocatedEstimateCents: number;
  unestimatedCount: number;
}

export function computeBudget(
  me: MemberId,
  activeMemberIds: MemberId[],
  items: BudgetItem[],
  expenses: BudgetExpense[],
): TripBudget {
  const active = new Set(activeMemberIds);
  const estimateByMember = new Map<MemberId, number>();
  const paidItems = new Set<string>();
  let spentCents = 0;
  let proposedCents = 0;
  let unestimatedCount = 0;
  let unallocatedEstimateCents = 0;
  const addShare = ({ memberId, shareCents }: Expense["shares"][number]) => {
    estimateByMember.set(memberId, (estimateByMember.get(memberId) ?? 0) + shareCents);
  };

  for (const expense of expenses) {
    spentCents += expense.amountCents;
    expense.shares.forEach(addShare);
    if (expense.itemId) paidItems.add(expense.itemId);
  }

  const mySpentShareCents = estimateByMember.get(me) ?? 0;
  let estimatedTotalCents = spentCents;
  for (const item of items) {
    // Recorded shares are authoritative regardless of participation or item status.
    if (paidItems.has(item.id)) continue;
    if (item.estimatedCents === null) {
      if (item.status !== "proposed") unestimatedCount++;
      continue;
    }
    if (item.estimatedCents === 0) continue;
    if (item.status === "proposed") {
      proposedCents += item.estimatedCents;
      continue;
    }
    estimatedTotalCents += item.estimatedCents;
    const people = participantsFor(item, active);
    if (people.length) estimateShares(item.estimatedCents, people).forEach(addShare);
    else unallocatedEstimateCents += item.estimatedCents;
  }

  return {
    estimatedTotalCents, spentCents, proposedCents, unestimatedCount, unallocatedEstimateCents, estimateByMember,
    percentSpent: estimatedTotalCents === 0 ? 0 : Math.round((spentCents / estimatedTotalCents) * 100),
    myEstimateCents: estimateByMember.get(me) ?? 0,
    mySpentShareCents,
  };
}

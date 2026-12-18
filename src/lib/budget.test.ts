import { describe, expect, it } from "vitest";
import { splitEvenly } from "./balances";
import { computeBudget, estimateShares, participantsFor, type BudgetExpense, type BudgetItem } from "./budget";

const crew = ["alex", "sam", "jo", "kim"];

const paid = (id: string, itemId: string | null, amountCents: number, people = crew): BudgetExpense => ({
  id,
  itemId,
  amountCents,
  paidBy: "alex",
  shares: splitEvenly(amountCents, people),
});

describe("computeBudget", () => {
  it("adds estimates before anyone has paid", () => {
    const items: BudgetItem[] = [
      { id: "aquarium", status: "planned", estimatedCents: 24000, participantIds: [] },
      { id: "transport", status: "booked", estimatedCents: 40000, participantIds: [] },
    ];
    const b = computeBudget("kim", crew, items, []);
    expect(b.estimatedTotalCents).toBe(64000);
    expect(b.spentCents).toBe(0);
    expect(b.myEstimateCents).toBe(16000);
  });

  it("replaces an item's estimate with what was actually paid", () => {
    const items: BudgetItem[] = [{ id: "airbnb", status: "booked", estimatedCents: 100000, participantIds: [] }];
    const b = computeBudget("kim", crew, items, [paid("e1", "airbnb", 120000)]);
    expect(b.estimatedTotalCents).toBe(120000);
    expect(b.spentCents).toBe(120000);
    expect(b.myEstimateCents).toBe(30000);
    expect(b.mySpentShareCents).toBe(30000);
  });

  it("matches the reviewer's example: $2,140 estimated, $1,200 spent", () => {
    const items: BudgetItem[] = [
      { id: "airbnb", status: "booked", estimatedCents: 120000, participantIds: [] },
      { id: "aquarium", status: "planned", estimatedCents: 24000, participantIds: [] },
      { id: "transport", status: "planned", estimatedCents: 40000, participantIds: [] },
      { id: "dinner", status: "planned", estimatedCents: 30000, participantIds: [] },
    ];
    const b = computeBudget("kim", crew, items, [paid("e1", "airbnb", 120000)]);
    expect(b.estimatedTotalCents).toBe(214000);
    expect(b.spentCents).toBe(120000);
    expect(b.myEstimateCents).toBe(53500);
  });

  it("splits an estimate only between the item's participants", () => {
    const items: BudgetItem[] = [
      { id: "surf", status: "planned", estimatedCents: 30000, participantIds: ["jo", "kim", "sam"] },
    ];
    expect(computeBudget("kim", crew, items, []).myEstimateCents).toBe(10000);
    expect(computeBudget("alex", crew, items, []).myEstimateCents).toBe(0);
  });

  it("keeps proposed items out of the total", () => {
    const items: BudgetItem[] = [
      { id: "kayak", status: "proposed", estimatedCents: 20000, participantIds: [] },
      { id: "museum", status: "planned", estimatedCents: 8000, participantIds: [] },
    ];
    const b = computeBudget("kim", crew, items, []);
    expect(b.estimatedTotalCents).toBe(8000);
    expect(b.proposedCents).toBe(20000);
  });

  it("counts expenses that aren't linked to an item, including ones whose item was deleted", () => {
    const b = computeBudget("kim", crew, [], [paid("groceries", null, 8500, ["alex", "sam", "jo", "kim"]), paid("old", "deleted-item", 4000)]);
    expect(b.estimatedTotalCents).toBe(12500);
    expect(b.spentCents).toBe(12500);
    expect(b.myEstimateCents).toBe(2125 + 1000);
  });

  it("counts free items as $0 and doesn't flag them", () => {
    const items: BudgetItem[] = [{ id: "walk", status: "planned", estimatedCents: 0, participantIds: [] }];
    const b = computeBudget("kim", crew, items, []);
    expect(b.estimatedTotalCents).toBe(0);
    expect(b.unestimatedCount).toBe(0);
  });

  it("flags planned and booked items nobody has estimated yet", () => {
    const items: BudgetItem[] = [
      { id: "market", status: "planned", estimatedCents: null, participantIds: [] },
      { id: "ski", status: "booked", estimatedCents: null, participantIds: [] },
      { id: "kayak", status: "proposed", estimatedCents: null, participantIds: [] },
    ];
    const b = computeBudget("kim", crew, items, []);
    expect(b.estimatedTotalCents).toBe(0);
    expect(b.unestimatedCount).toBe(2);
  });

  it("doesn't flag an unestimated item once it has a real cost", () => {
    const items: BudgetItem[] = [{ id: "market", status: "planned", estimatedCents: null, participantIds: [] }];
    const b = computeBudget("kim", crew, items, [paid("e", "market", 4000)]);
    expect(b.unestimatedCount).toBe(0);
    expect(b.estimatedTotalCents).toBe(4000);
  });
});

it("keeps Nobody distinct from Everyone and preserves remainder cents and past obligations", () => {
  const items: BudgetItem[] = [
    { id: "none", status: "planned", estimatedCents: 201, participantIds: [], everyoneParticipates: false },
    { id: "selected", status: "booked", estimatedCents: 101, participantIds: ["kim", "alex", "former"], everyoneParticipates: false },
    { id: "paid", status: "booked", estimatedCents: 999, participantIds: [], everyoneParticipates: false },
    { id: "all", status: "planned", estimatedCents: 5, participantIds: [], everyoneParticipates: true },
    { id: "idea", status: "proposed", estimatedCents: 55, participantIds: [], everyoneParticipates: true },
  ];
  const budget = computeBudget("kim", crew, items, [paid("expense", "paid", 7, ["former"])]);
  expect(budget).toMatchObject({ estimatedTotalCents: 314, spentCents: 7, unallocatedEstimateCents: 201,
    myEstimateCents: 51, proposedCents: 55 });
  expect(Object.fromEntries(budget.estimateByMember)).toEqual({ former: 7, alex: 53, kim: 51, sam: 1, jo: 1 });
  const allocated = [...budget.estimateByMember.values()].reduce((sum, cents) => sum + cents, 0);
  expect(allocated + budget.unallocatedEstimateCents).toBe(budget.estimatedTotalCents);
  const planShares = [items[1], items[3]].flatMap((item) =>
    estimateShares(item.estimatedCents, participantsFor(item, new Set(crew))),
  );
  for (const member of crew) {
    const cents = planShares.filter((share) => share.memberId === member).reduce((sum, share) => sum + share.shareCents, 0);
    expect(budget.estimateByMember.get(member)).toBe(cents);
  }
  const former = computeBudget("former", crew, items, [paid("expense", "paid", 7, ["former"])]);
  expect(former).toMatchObject({ myEstimateCents: 7, mySpentShareCents: 7 });
});
it("counts multiple deposits against a linked estimate once, keeping recorded and forecast totals distinct", () => {
  const items: BudgetItem[] = [
    { id: "hotel", estimatedCents: 20001, status: "booked", participantIds: [] },
    { id: "train", estimatedCents: 8001, status: "planned", participantIds: [] },
    { id: "free", estimatedCents: 0, status: "planned", participantIds: [] },
    { id: "missing", estimatedCents: null, status: "planned", participantIds: [] },
  ];
  const result = computeBudget("alex", crew, items, [paid("a", "hotel", 2501), paid("b", "hotel", 1001)]);
  expect(result).toMatchObject({
    spentCents: 3502, estimatedTotalCents: 11503, mySpentShareCents: 877, myEstimateCents: 2878,
    unestimatedCount: 1,
  });
});

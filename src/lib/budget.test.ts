import { describe, expect, it } from "vitest";
import { splitEvenly } from "./balances";
import { computeBudget, type BudgetExpense, type BudgetItem } from "./budget";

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
    expect(b.percentSpent).toBe(0);
  });

  it("replaces an item's estimate with what was actually paid", () => {
    const items: BudgetItem[] = [{ id: "airbnb", status: "booked", estimatedCents: 100000, participantIds: [] }];
    const b = computeBudget("kim", crew, items, [paid("e1", "airbnb", 120000)]);
    expect(b.estimatedTotalCents).toBe(120000);
    expect(b.spentCents).toBe(120000);
    expect(b.myEstimateCents).toBe(30000);
    expect(b.mySpentShareCents).toBe(30000);
    expect(b.percentSpent).toBe(100);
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
    expect(b.percentSpent).toBe(56);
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

  it("ignores items with no estimate", () => {
    const items: BudgetItem[] = [{ id: "hike", status: "planned", estimatedCents: null, participantIds: [] }];
    expect(computeBudget("kim", crew, items, []).estimatedTotalCents).toBe(0);
  });
});

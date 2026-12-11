import { describe, expect, it } from "vitest";
import { assertValidExpense, computeBalances, settleUp } from "../balances";
import { computeBudget } from "../budget";
import * as api from "./index";

describe("sample data", () => {
  it("has expenses whose shares add up", async () => {
    for (const e of await api.listExpenses("lisbon")) assertValidExpense(e);
  });

  it("only uses trip members in items, expenses and settlements", async () => {
    const trip = (await api.getTrip("lisbon"))!;
    const ids = new Set(trip.members.map((m) => m.id));
    for (const i of await api.listItems("lisbon")) i.participantIds.forEach((p) => expect(ids.has(p)).toBe(true));
    for (const e of await api.listExpenses("lisbon")) {
      expect(ids.has(e.paidBy)).toBe(true);
      e.shares.forEach((s) => expect(ids.has(s.memberId)).toBe(true));
    }
    for (const s of await api.listSettlements("lisbon")) {
      expect(ids.has(s.from) && ids.has(s.to)).toBe(true);
    }
  });

  it("tells the story the designs show: Kim owes Alex $257", async () => {
    const trip = (await api.getTrip("lisbon"))!;
    const balances = computeBalances(trip.members.map((m) => m.id), await api.listExpenses("lisbon"), []);
    expect(balances.find((b) => b.memberId === "kim")?.netCents).toBe(-25700);
    expect(settleUp(balances)).toContainEqual({ from: "kim", to: "alex", amountCents: 25700 });
  });

  it("gives Kim a budget", async () => {
    const trip = (await api.getTrip("lisbon"))!;
    const budget = computeBudget("kim", trip.members.map((m) => m.id), await api.listItems("lisbon"), await api.listExpenses("lisbon"));
    expect(budget.estimatedTotalCents).toBe(155000);
    expect(budget.spentCents).toBe(137000);
    expect(budget.proposedCents).toBe(50000);
    expect(budget.myEstimateCents).toBe(29300);
  });

  it("returns copies, so screens can't change the sample data", async () => {
    const a = (await api.getTrip("lisbon"))!;
    a.name = "Changed";
    expect((await api.getTrip("lisbon"))!.name).toBe("Lisbon long weekend");
  });

  it("finds nothing for unknown trips and invite codes", async () => {
    expect(await api.getTrip("nope")).toBeNull();
    expect(await api.getTripPreview("nope")).toBeNull();
  });
});

describe("writes", () => {
  it("all return not_implemented for now", async () => {
    const results = await Promise.all([
      api.createTrip({ name: "x", currency: "USD" }),
      api.joinTrip("lisbon-demo", "Kim"),
      api.createExpense("lisbon", { title: "x", amountCents: 1, paidBy: "kim", shares: [], splitType: "equal" }),
      api.joinExpenses(["e-airbnb"]),
      api.recordSettlement("lisbon", "alex", 100),
      api.setParticipation("hike", "kim", true),
    ]);
    for (const r of results) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("not_implemented");
    }
  });
});

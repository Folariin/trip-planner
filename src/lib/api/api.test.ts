import { describe, expect, it } from "vitest";
import { assertValidExpense, computeBalances, settleUp, settleUpWithPending } from "../balances";
import { computeBudget } from "../budget";
import { catchUpTotals, planCatchUp } from "../catchUp";
import * as api from "./index";
import { demoReads } from "./sources/demo";

const lisbon = async () => {
  const trip = (await demoReads.getTrip("lisbon"))!;
  return {
    trip,
    ids: trip.members.map((m) => m.id),
    items: await demoReads.listItems("lisbon"),
    expenses: await demoReads.listExpenses("lisbon"),
    settlements: await demoReads.listSettlements("lisbon"),
  };
};

describe("sample data", () => {
  it("has a full trip behind every trip in the list", async () => {
    const trips = await demoReads.listMyTrips();
    expect(trips.map((t) => t.id).sort()).toEqual(["banff", "lisbon"]);
    for (const t of trips) {
      const trip = await demoReads.getTrip(t.id);
      expect(trip?.name).toBe(t.name);
      for (const e of await demoReads.listExpenses(t.id)) assertValidExpense(e);
    }
  });

  it("derives each trip's balance from its own data", async () => {
    const trips = await demoReads.listMyTrips();
    expect(trips.find((t) => t.id === "lisbon")?.myNetCents).toBe(-20000);
    expect(trips.find((t) => t.id === "banff")?.myNetCents).toBe(0);
  });

  it("only uses trip members in items, expenses and settlements", async () => {
    for (const t of await demoReads.listMyTrips()) {
      const ids = new Set((await demoReads.getTrip(t.id))!.members.map((m) => m.id));
      for (const i of await demoReads.listItems(t.id)) i.participantIds.forEach((p) => expect(ids.has(p)).toBe(true));
      for (const e of await demoReads.listExpenses(t.id)) {
        expect(ids.has(e.paidBy)).toBe(true);
        e.shares.forEach((s) => expect(ids.has(s.memberId)).toBe(true));
      }
      for (const s of await demoReads.listSettlements(t.id)) expect(ids.has(s.from) && ids.has(s.to)).toBe(true);
    }
  });

  it("has a free item and an unestimated item, and they're different", async () => {
    const { items } = await lisbon();
    expect(items.find((i) => i.id === "walk")?.estimatedCents).toBe(0);
    expect(items.find((i) => i.id === "market")?.estimatedCents).toBeNull();
  });

  it("gives Kim an existing share, joinable costs and a custom split to ask about", async () => {
    const { expenses } = await lisbon();
    const plan = planCatchUp(expenses, "kim");
    expect(plan.filter((e) => e.kind === "existing").map((e) => e.expenseId)).toEqual(["e-airbnb"]);
    expect(plan.filter((e) => e.kind === "joinable").map((e) => e.expenseId)).toEqual(["e-taxi", "e-sintra", "e-groceries"]);
    expect(plan.filter((e) => e.kind === "custom").map((e) => e.expenseId)).toEqual(["e-cooking"]);
    const all = catchUpTotals(plan, new Set(["e-taxi", "e-sintra", "e-groceries"]));
    expect(all.totalCents).toBe(20000 + 1200 + 4500 + 1700);
  });

  it("doesn't tell Sam to pay again what he already sent", async () => {
    const { ids, expenses, settlements } = await lisbon();
    const balances = computeBalances(ids, expenses, settlements.filter((s) => s.confirmedAt));
    const pending = settlements.filter((s) => !s.confirmedAt);
    const sam = (payments: { from: string; amountCents: number }[]) =>
      payments.filter((p) => p.from === "sam").reduce((t, p) => t + p.amountCents, 0);
    expect(sam(settleUp(balances))).toBe(32250);
    expect(sam(settleUpWithPending(balances, pending))).toBe(22250);
  });

  it("gives Kim a budget", async () => {
    const { ids, items, expenses } = await lisbon();
    const budget = computeBudget("kim", ids, items, expenses);
    expect(budget.estimatedTotalCents).toBe(179000);
    expect(budget.spentCents).toBe(161000);
    expect(budget.proposedCents).toBe(50000);
    expect(budget.myEstimateCents).toBe(23600);
    expect(budget.unestimatedCount).toBe(1);
  });

  it("returns copies, so screens can't change the sample data", async () => {
    const a = (await demoReads.getTrip("lisbon"))!;
    a.name = "Changed";
    expect((await demoReads.getTrip("lisbon"))!.name).toBe("Lisbon long weekend");
  });

  it("finds invite links for sample trips and nothing for unknown ones", async () => {
    expect((await demoReads.getTripPreview("lisbon-demo"))?.demoTripId).toBe("lisbon");
    expect(await demoReads.getTrip("nope")).toBeNull();
    expect(await demoReads.getTripPreview("nope")).toBeNull();
  });
});

describe("writes", () => {
  it("unfinished writes return not_implemented", async () => {
    const results = await Promise.all([
      api.resetInviteCode("lisbon"),
    ]);
    for (const r of results) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("not_implemented");
    }
  });
  it("identity and trip writes save nothing in demo mode", async () => {
    const saved = process.env.NEXT_PUBLIC_DATA_SOURCE;
    process.env.NEXT_PUBLIC_DATA_SOURCE = "demo";
    try {
      for (const result of [
        await api.saveMyName("Kim"),
        await api.createTrip({ name: "Lisbon", currency: "USD" }, "draft-id"),
        await api.joinTrip("lisbon-demo", "Kim"),
        await api.setParticipation("walk", "kim", true, "kim"),
        await api.writeSettlement({ tripId: "lisbon", actorId: "kim", requestId: "draft", operation: "cancel", settlementId: "payment" }),
        await api.writeTripMembership({ tripId: "lisbon", actorId: "kim", requestId: "draft", revision: 1 }),
        await api.writeExpenseEnrollment({ tripId: "lisbon", actorId: "kim", requestId: "draft", changes: [] }),
        await api.writeExpense({ tripId: "lisbon", actorId: "kim", requestId: "draft", title: "Cost",
          amountCents: 1, paidBy: "kim", memberIds: ["kim"], itemId: null }),
      ]) {
        expect(result).toMatchObject({ ok: false, error: { code: "not_implemented" } });
      }
    } finally {
      if (saved === undefined) delete process.env.NEXT_PUBLIC_DATA_SOURCE;
      else process.env.NEXT_PUBLIC_DATA_SOURCE = saved;
    }
  });
});

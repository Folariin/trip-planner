import { describe, expect, it } from "vitest";
import {
  addMemberToEqualSplit,
  computeBalances,
  settleUp,
  settleUpWithPending,
  summarizeBalances,
  shareOf,
  splitEvenly,
  type Expense,
} from "./balances";
import { parseToCents } from "./money";

const equalExpense = (id: string, amountCents: number, paidBy: string, members: string[]): Expense => ({
  id,
  amountCents,
  paidBy,
  shares: splitEvenly(amountCents, members),
});

describe("splitEvenly", () => {
  it("splits evenly when it divides", () => {
    expect(splitEvenly(900, ["a", "b", "c"]).map((s) => s.shareCents)).toEqual([300, 300, 300]);
  });

  it("gives leftover cents to the first people and always adds up", () => {
    const shares = splitEvenly(1000, ["a", "b", "c"]);
    expect(shares.map((s) => s.shareCents)).toEqual([334, 333, 333]);
    expect(shares.reduce((t, s) => t + s.shareCents, 0)).toBe(1000);
  });

  it("rejects empty splits, duplicates and non-integer amounts", () => {
    expect(() => splitEvenly(100, [])).toThrow();
    expect(() => splitEvenly(100, ["a", "a"])).toThrow();
    expect(() => splitEvenly(10.5, ["a"])).toThrow();
  });
});

describe("computeBalances", () => {
  it("works out paid, share and net", () => {
    const balances = computeBalances(
      ["alex", "sam", "jo"],
      [equalExpense("airbnb", 90000, "alex", ["alex", "sam", "jo"])],
    );
    expect(balances).toEqual([
      { memberId: "alex", paidCents: 90000, shareCents: 30000, netCents: 60000 },
      { memberId: "sam", paidCents: 0, shareCents: 30000, netCents: -30000 },
      { memberId: "jo", paidCents: 0, shareCents: 30000, netCents: -30000 },
    ]);
  });

  it("counts settlements already paid", () => {
    const balances = computeBalances(
      ["alex", "sam"],
      [equalExpense("dinner", 4000, "alex", ["alex", "sam"])],
      [{ from: "sam", to: "alex", amountCents: 2000 }],
    );
    expect(balances.map((b) => b.netCents)).toEqual([0, 0]);
  });

  it("rejects an expense whose shares don't add up", () => {
    const bad: Expense = {
      id: "bad",
      amountCents: 1000,
      paidBy: "a",
      shares: [{ memberId: "a", shareCents: 400 }],
    };
    expect(() => computeBalances(["a"], [bad])).toThrow(/add up/);
  });
});

describe("late joiner", () => {
  it("recalculates an equal split when someone joins", () => {
    const airbnb = equalExpense("airbnb", 100000, "alex", ["alex", "sam", "jo", "kim"]);
    const updated = addMemberToEqualSplit(airbnb, "new");
    expect(updated.shares.map((s) => s.shareCents)).toEqual([20000, 20000, 20000, 20000, 20000]);

    const balances = computeBalances(["alex", "sam", "jo", "kim", "new"], [updated]);
    expect(balances.find((b) => b.memberId === "alex")?.netCents).toBe(80000);
    expect(balances.find((b) => b.memberId === "new")?.netCents).toBe(-20000);
  });

  it("does nothing if the person is already in the split", () => {
    const e = equalExpense("x", 300, "a", ["a", "b"]);
    expect(addMemberToEqualSplit(e, "a")).toBe(e);
  });
});

describe("settleUp", () => {
  it("returns no payments when everyone is even", () => {
    expect(settleUp(computeBalances(["a", "b"], []))).toEqual([]);
  });

  it("brings everyone to zero with at most n - 1 payments", () => {
    const members = ["alex", "sam", "jo", "kim"];
    const balances = computeBalances(members, [
      equalExpense("airbnb", 120000, "alex", members),
      equalExpense("car", 30000, "sam", members),
      equalExpense("dinner", 10001, "jo", ["alex", "jo", "kim"]),
    ]);
    const payments = settleUp(balances);
    expect(payments.length).toBeLessThanOrEqual(members.length - 1);

    const net = new Map(balances.map((b) => [b.memberId, b.netCents]));
    for (const p of payments) {
      net.set(p.from, (net.get(p.from) ?? 0) + p.amountCents);
      net.set(p.to, (net.get(p.to) ?? 0) - p.amountCents);
    }
    expect(members.map((m) => net.get(m))).toEqual([0, 0, 0, 0]);
  });

  it("refuses balances that don't add up to zero", () => {
    expect(() =>
      settleUp([{ memberId: "a", paidCents: 0, shareCents: 0, netCents: 5 }]),
    ).toThrow();
  });
});

describe("parseToCents", () => {
  it("parses common inputs", () => {
    expect(parseToCents("45")).toBe(4500);
    expect(parseToCents("45.5")).toBe(4550);
    expect(parseToCents("1,200.99")).toBe(120099);
  });

  it("rejects invalid inputs", () => {
    expect(parseToCents("abc")).toBeNull();
    expect(parseToCents("1.234")).toBeNull();
    expect(parseToCents("-5")).toBeNull();
  });
});

describe("settleUpWithPending", () => {
  const members = ["alex", "sam", "kim"];
  // Alex paid $300 for all three: Sam and Kim each owe $100.
  const balances = computeBalances(members, [equalExpense("cabin", 30000, "alex", members)]);

  it("doesn't suggest a payment that's already been sent", () => {
    const pending = [{ from: "sam", to: "alex", amountCents: 10000 }];
    expect(settleUp(balances)).toContainEqual({ from: "sam", to: "alex", amountCents: 10000 });
    const suggestions = settleUpWithPending(balances, pending);
    expect(suggestions).toEqual([{ from: "kim", to: "alex", amountCents: 10000 }]);
  });

  it("only suggests what's left after a partial payment", () => {
    const suggestions = settleUpWithPending(balances, [{ from: "kim", to: "alex", amountCents: 4000 }]);
    expect(suggestions).toContainEqual({ from: "kim", to: "alex", amountCents: 6000 });
    expect(suggestions).toContainEqual({ from: "sam", to: "alex", amountCents: 10000 });
  });

  it("never asks the receiver to pay back an unconfirmed overpayment", () => {
    const suggestions = settleUpWithPending(balances, [
      { from: "kim", to: "alex", amountCents: 12000 },
      { from: "sam", to: "alex", amountCents: 10000 },
    ]);
    expect(suggestions).toEqual([]);
  });

  it("never creates a suggestion for the receiver of a pending payment", () => {
    // Kim (who owes nothing) sends Alex money by mistake: nobody is told to do anything new.
    const even = computeBalances(members, []);
    expect(settleUpWithPending(even, [{ from: "kim", to: "alex", amountCents: 5000 }])).toEqual([]);
  });

  it("leaves everyone else's suggestions exactly as they were", () => {
    // Alex is owed $200 and Jo $100; Sam, Kim and Dev owe $100 each.
    const four = ["alex", "jo", "sam", "kim", "dev"];
    const b = computeBalances(four, [
      { id: "a", amountCents: 30000, paidBy: "alex", shares: splitEvenly(30000, ["alex", "sam", "kim"]) },
      { id: "j", amountCents: 20000, paidBy: "jo", shares: splitEvenly(20000, ["jo", "dev"]) },
    ]);
    const before = settleUp(b);
    const after = settleUpWithPending(b, [{ from: "kim", to: "jo", amountCents: 10000 }]);
    // Only Kim's own suggestion changes; she isn't told to pay again.
    expect(after.filter((s) => s.from !== "kim")).toEqual(before.filter((s) => s.from !== "kim"));
    expect(after.filter((s) => s.from === "kim")).toEqual([]);
  });

  it("counts a payment sent to a different person than suggested, up to what the sender owes", () => {
    const b = computeBalances(["alex", "jo", "kim"], [
      { id: "a", amountCents: 20000, paidBy: "alex", shares: splitEvenly(20000, ["alex", "kim"]) },
      { id: "j", amountCents: 10000, paidBy: "jo", shares: splitEvenly(10000, ["jo", "kim"]) },
    ]);
    // Kim owes $150: suggested $100 to Alex and $50 to Jo. She sends Jo $100 (pending).
    expect(settleUp(b)).toEqual([
      { from: "kim", to: "alex", amountCents: 10000 },
      { from: "kim", to: "jo", amountCents: 5000 },
    ]);
    expect(settleUpWithPending(b, [{ from: "kim", to: "jo", amountCents: 10000 }])).toEqual([
      { from: "kim", to: "alex", amountCents: 5000 },
    ]);
  });

  it("doesn't change the balances it was given", () => {
    const before = JSON.stringify(balances);
    settleUpWithPending(balances, [{ from: "sam", to: "alex", amountCents: 10000 }]);
    expect(JSON.stringify(balances)).toBe(before);
  });

  it("refuses pending payments with unknown people or bad amounts", () => {
    expect(() => settleUpWithPending(balances, [{ from: "zed", to: "alex", amountCents: 100 }])).toThrow();
    expect(() => settleUpWithPending(balances, [{ from: "sam", to: "alex", amountCents: 10.5 }])).toThrow();
    expect(() => settleUpWithPending(balances, [{ from: "sam", to: "alex", amountCents: 0 }])).toThrow();
  });
});

describe("shareOf", () => {
  const e = { id: "x", amountCents: 1, paidBy: "a", shares: splitEvenly(1, ["a", "b"]) };
  it("tells a zero-cent share apart from not being in the split", () => {
    expect(shareOf(e, "a")).toBe(1);
    expect(shareOf(e, "b")).toBe(0);
    expect(shareOf(e, "c")).toBeNull();
  });
});

describe("money edge cases", () => {
  it("splits a single cent without losing it", () => {
    const shares = splitEvenly(1, ["a", "b", "c"]);
    expect(shares.map((s) => s.shareCents)).toEqual([1, 0, 0]);
  });

  it("stays exact with very large amounts", () => {
    const total = 999_999_999_99; // just under $1 billion, in cents
    const shares = splitEvenly(total, ["a", "b", "c", "d", "e", "f", "g"]);
    expect(shares.reduce((t, s) => t + s.shareCents, 0)).toBe(total);
    expect(Number.isSafeInteger(total * 7)).toBe(true);
  });

  it("keeps someone who left in the balances", () => {
    // Dev left the trip but was in the groceries: he still owes his share.
    const balances = computeBalances(["alex", "sam"], [equalExpense("groceries", 9000, "alex", ["alex", "sam", "dev"])]);
    expect(balances.find((b) => b.memberId === "dev")?.netCents).toBe(-3000);
    expect(balances.reduce((t, b) => t + b.netCents, 0)).toBe(0);
  });

  it("settles a group where every net is a 1-cent remainder", () => {
    const members = ["a", "b", "c"];
    const balances = computeBalances(members, [equalExpense("x", 100, "a", members)]);
    const payments = settleUp(balances);
    const net = new Map(balances.map((b) => [b.memberId, b.netCents]));
    for (const p of payments) {
      net.set(p.from, net.get(p.from)! + p.amountCents);
      net.set(p.to, net.get(p.to)! - p.amountCents);
    }
    expect([...net.values()]).toEqual([0, 0, 0]);
  });
});


describe("summarizeBalances", () => {
  it("keeps paid and shares separate from transfers, including a former payer, zero shares and penny rounding", () => {
    const expenses = [
      equalExpense("rounding", 5, "former", ["former", "a"]),
      { id: "custom", paidBy: "a", amountCents: 2, shares: [
        { memberId: "a", shareCents: 0 }, { memberId: "former", shareCents: 2 },
      ] },
    ];
    const pending = { from: "a", to: "former", amountCents: 1, confirmedAt: null };
    const before = summarizeBalances(["a", "idle"], expenses, [pending]);
    expect(before.balances).toEqual([
      { memberId: "a", paidCents: 2, shareCents: 2, netCents: 0 },
      { memberId: "idle", paidCents: 0, shareCents: 0, netCents: 0 },
      { memberId: "former", paidCents: 5, shareCents: 5, netCents: 0 },
    ]);
    expect(before.payments).toEqual([]);
    expect(before.pending).toEqual([pending]);
    const overpaid = summarizeBalances(["a", "idle"], expenses, [{ ...pending, confirmedAt: "confirmed" }]);
    expect(overpaid.payments).toEqual([{ from: "former", to: "a", amountCents: 1 }]);
    expect(overpaid.pending).toEqual([]);
  });

  it("reduces a suggestion without changing confirmed balances", () => {
    const expense = equalExpense("train", 1001, "a", ["a", "former"]);
    const payment = { from: "former", to: "a", amountCents: 200 };
    const summary = summarizeBalances(["a", "former"], [expense], [
      { ...payment, confirmedAt: null }, { ...payment, confirmedAt: "confirmed" },
    ]);
    expect(summary.payments).toEqual([{ ...payment, amountCents: 100 }]);
    expect(summary.balances.find((balance) => balance.memberId === "former")?.netCents).toBe(-300);
  });

  it("breaks tied amounts the same way across roster orderings", () => {
    const balances = computeBalances(["c", "d", "a", "b"], [
      equalExpense("first", 100, "d", ["a"]), equalExpense("second", 100, "c", ["b"]),
    ]);
    const expected = [{ from: "a", to: "c", amountCents: 100 }, { from: "b", to: "d", amountCents: 100 }];
    expect(settleUp(balances)).toEqual(expected);
    expect(settleUp([...balances].reverse())).toEqual(expected);
    expect(summarizeBalances(["a"], [], []).payments).toEqual([]);
  });
});
it("conserves every cent with a deterministic greedy result even when fewer transfers exist", () => {
  const rows = Object.entries({ a: -8, b: -7, c: -5, d: 10, e: 8, f: 2 })
    .map(([memberId, netCents]) => ({ memberId, netCents, paidCents: 0, shareCents: 0 }));
  const payments = settleUp(rows);
  expect(settleUp([...rows].reverse())).toEqual(payments);
  expect(payments).toHaveLength(5);
  const clear = (moves: typeof payments) => rows.map((row) => moves.reduce((net, move) =>
    net + (move.from === row.memberId ? move.amountCents : 0) - (move.to === row.memberId ? move.amountCents : 0),
    row.netCents));
  expect(clear(payments)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(clear([
    { from: "a", to: "e", amountCents: 8 }, { from: "b", to: "d", amountCents: 7 },
    { from: "c", to: "d", amountCents: 3 }, { from: "c", to: "f", amountCents: 2 },
  ])).toEqual([0, 0, 0, 0, 0, 0]);
});

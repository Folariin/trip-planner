import { describe, expect, it } from "vitest";
import { addMemberToEqualSplit, computeBalances, splitEvenly } from "./balances";
import { activityGroups, appliesToItem, catchUpTotals, hasCatchUpContent, planCatchUp, type CatchUpExpense } from "./catchUp";

const equal = (id: string, amountCents: number, people: string[], paidBy = people[0]): CatchUpExpense => ({
  id, amountCents, paidBy, splitType: "equal", shares: splitEvenly(amountCents, people),
});
const custom = (id: string, shares: [string, number][], paidBy = shares[0][0]): CatchUpExpense => ({
  id, paidBy, splitType: "custom",
  amountCents: shares.reduce((t, [, c]) => t + c, 0),
  shares: shares.map(([memberId, shareCents]) => ({ memberId, shareCents })),
});

const four = ["alex", "sam", "jo", "dev"];

describe("planCatchUp", () => {
  const expenses = [
    equal("airbnb", 100000, [...four, "kim"]), // Kim already in
    equal("taxi", 6000, four),
    custom("class", [["jo", 9000], ["alex", 6000], ["sam", 9000]]),
  ];
  const plan = planCatchUp(expenses, "kim");

  it("sorts costs into existing, joinable and custom", () => {
    expect(plan.map((e) => e.kind)).toEqual(["existing", "joinable", "custom"]);
  });

  it("keeps existing shares as they are", () => {
    expect(plan[0]).toEqual({ kind: "existing", expenseId: "airbnb", myShareCents: 20000 });
  });

  it("previews a join with the same engine as addMemberToEqualSplit", () => {
    const entry = plan[1];
    if (entry.kind !== "joinable") throw new Error("expected joinable");
    const engine = addMemberToEqualSplit(expenses[1], "kim");
    expect(entry.sharesIfJoined).toEqual(engine.shares);
    expect(entry.myShareCents).toBe(1200);
    expect(entry.othersBefore).toEqual({ min: 1500, max: 1500 });
    expect(entry.othersAfter).toEqual({ min: 1200, max: 1200 });
  });

  it("never guesses a share for a custom split", () => {
    expect(plan[2]).toEqual({ kind: "custom", expenseId: "class" });
  });

  it("treats a custom split I'm already in as existing, with its real amount", () => {
    const [entry] = planCatchUp([custom("gift", [["alex", 700], ["kim", 300]])], "kim");
    expect(entry).toEqual({ kind: "existing", expenseId: "gift", myShareCents: 300 });
  });

  it("keeps shares adding up when cents don't divide evenly", () => {
    const [entry] = planCatchUp([equal("odd", 1001, ["a", "b", "c"])], "kim");
    if (entry.kind !== "joinable") throw new Error("expected joinable");
    expect(entry.sharesIfJoined.reduce((t, s) => t + s.shareCents, 0)).toBe(1001);
    expect(entry.othersAfter).toEqual({ min: 250, max: 251 });
    expect(entry.myShareCents).toBe(250);
  });

  it("handles a 1-cent cost", () => {
    const [entry] = planCatchUp([equal("penny", 1, ["a", "b"])], "kim");
    if (entry.kind !== "joinable") throw new Error("expected joinable");
    expect(entry.sharesIfJoined.reduce((t, s) => t + s.shareCents, 0)).toBe(1);
    expect(entry.myShareCents).toBe(0);
  });

  it("rejects an expense whose shares don't add up", () => {
    const bad: CatchUpExpense = { id: "bad", amountCents: 100, paidBy: "a", splitType: "equal", shares: [{ memberId: "a", shareCents: 99 }] };
    expect(() => planCatchUp([bad], "kim")).toThrow(/add up/);
  });
});

describe("catchUpTotals", () => {
  const expenses = [
    equal("airbnb", 100000, [...four, "kim"]),
    equal("taxi", 6000, four),
    equal("sintra", 22500, four),
    custom("class", [["jo", 9000], ["alex", 6000], ["sam", 9000]]),
  ];
  const plan = planCatchUp(expenses, "kim");

  it("always counts existing shares, even when nothing is selected", () => {
    const t = catchUpTotals(plan, new Set());
    expect(t.existingCents).toBe(20000);
    expect(t.totalCents).toBe(20000);
    expect(t.toJoin).toEqual([]);
  });

  it("adds selected joinable costs on top of existing ones", () => {
    const t = catchUpTotals(plan, new Set(["taxi", "sintra"]));
    expect(t.selectedCents).toBe(1200 + 4500);
    expect(t.totalCents).toBe(20000 + 1200 + 4500);
    expect(t.toJoin).toEqual(["taxi", "sintra"]);
  });

  it("never sends existing or custom costs to joinExpenses, even if selected", () => {
    const t = catchUpTotals(plan, new Set(["airbnb", "class", "taxi"]));
    expect(t.toJoin).toEqual(["taxi"]);
    expect(t.totalCents).toBe(20000 + 1200);
    expect(t.needsPayerCount).toBe(1);
  });

  it("matches the balances after joining", () => {
    const joined = expenses.map((e) => (e.id === "taxi" ? addMemberToEqualSplit(e, "kim") : e));
    const kim = computeBalances([...four, "kim"], joined).find((b) => b.memberId === "kim")!;
    expect(-kim.netCents).toBe(catchUpTotals(plan, new Set(["taxi"])).totalCents);
  });
});

describe("read-only catch-up and Plan applicability", () => {
  const active = new Set(["alex", "kim"]);
  const everyone = { id: "hike", status: "booked", estimatedCents: 1001, everyoneParticipates: true, participantIds: [] } as const;
  const item = { ...everyone, participantIds: [] as string[] };
  const nobody = { ...item, everyoneParticipates: false };
  const selected = { ...nobody, participantIds: ["alex"] };
  it("uses explicit participation modes and includes a recorded zero-cent share", () => {
    expect(appliesToItem(item, active, "kim", [])).toBe(true);
    expect(appliesToItem(nobody, active, "kim", [])).toBe(false);
    expect(appliesToItem(selected, active, "kim", [])).toBe(false);
    expect(appliesToItem(selected, active, "alex", [])).toBe(true);
    expect(appliesToItem(item, active, "former", [])).toBe(false);
    expect(appliesToItem(nobody, active, "former", [custom("covered", [["former", 0], ["alex", 1]])])).toBe(true);
  });

  it("preserves former-member shares and disallows previews for former viewers", () => {
    const locked = equal("locked", 501, ["alex", "former"]);
    expect(planCatchUp([locked], "kim", active)[0]).toMatchObject({ kind: "unavailable", reason: "former-participant" });
    expect(planCatchUp([locked], "former", active)[0]).toMatchObject({ kind: "existing", myShareCents: 250 });
    expect(planCatchUp([equal("ordinary", 100, ["alex"])], "former", active)[0])
      .toMatchObject({ kind: "unavailable", reason: "former-viewer" });
  });

  it("keeps scheduled estimates apart by status and preserves an explicit zero and the remainder", () => {
    const groups = activityGroups([item, { ...nobody, id: "free", status: "planned", estimatedCents: 0 },
      { ...item, id: "idea", status: "proposed", estimatedCents: null }], active, "kim");
    expect(groups.booked[0].mine).toBe(500);
    expect(groups.planned[0]).toMatchObject({ shares: [], item: { estimatedCents: 0 } });
    expect(groups.proposed[0].shares).toEqual([]);
    expect(hasCatchUpContent([], [])).toBe(false);
    expect(hasCatchUpContent([item], [])).toBe(true);
    expect(hasCatchUpContent([], [equal("cost", 1, ["alex"])] )).toBe(true);
  });
});

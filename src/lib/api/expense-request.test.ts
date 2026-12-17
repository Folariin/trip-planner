import { expect, it } from "vitest";
import { defaultExpenseMembers, MAX_EXPENSE_CENTS, restoreExpenseRequest, validExpense, validExpenseTitle } from "./expense-request";

it("distinguishes Nobody and selected members from Everyone and standalone costs", () => {
  const active = ["one", "two"];
  expect(defaultExpenseMembers(null, active)).toEqual(active);
  expect(defaultExpenseMembers({ everyoneParticipates: true, participantIds: [] }, active)).toEqual(active);
  expect(defaultExpenseMembers({ everyoneParticipates: false, participantIds: [] }, active)).toEqual([]);
  expect(defaultExpenseMembers({ everyoneParticipates: false, participantIds: ["former", "two"] }, active)).toEqual(["two"]);
});

it("validates integer cents and retains the original actor, request ID and selection on recovery", () => {
  const request = { tripId: "trip", actorId: "one", requestId: "request", title: "Parking",
    amountCents: MAX_EXPENSE_CENTS, paidBy: "one", memberIds: ["two"], itemId: null };
  expect(validExpense(request)).toBe(true);
  for (const changes of [{ amountCents: 0 }, { amountCents: 1.5 }, { amountCents: MAX_EXPENSE_CENTS + 1 },
    { title: "\u0085\u00a0" }, { title: "🚗".repeat(121) }, { memberIds: [] }, { memberIds: ["two", "two"] }]) {
    expect(validExpense({ ...request, ...changes })).toBe(false);
  }
  const raw = JSON.stringify(request);
  expect(restoreExpenseRequest(raw, "trip", "one")).toEqual(request);
  expect(restoreExpenseRequest(raw, "trip", "other")).toBeNull();
  expect(restoreExpenseRequest(raw, "other-trip", "one")).toBeNull();
});

it("rejects invisible-only titles while retaining meaningful format characters in visible text", () => {
  for (const title of ["\u200b\u200d\u2060", "\ufe0f\u3164\u2800", "\u{e0100}", "\u0001"]) {
    expect(validExpenseTitle(title)).toBe(false);
  }
  expect(validExpenseTitle("👩‍🍳 Dinner")).toBe(true);
  expect(validExpenseTitle("ص‌بح")).toBe(true);
});

import { expect, it } from "vitest";
import { splitEvenly } from "./balances";
import { previewEnrollment, restoreEnrollment, shareMap } from "./expenseEnrollment";

it("allocates before and after cents deterministically, independent of read order", () => {
  for (const amountCents of [1, 2, 5, 1001]) {
    const shares = splitEvenly(amountCents, ["d", "c", "b", "a"]);
    const expense = { id: "cost", paidBy: "d", amountCents, shares };
    const after = previewEnrollment(expense, "new", false)!;
    expect(previewEnrollment({ ...expense, shares: [...shares].reverse() }, "new", false)).toEqual(after);
    expect(after.reduce((sum, share) => sum + share.shareCents, 0)).toBe(amountCents);
    expect(shares.every((share) => shareMap(after)[share.memberId] <= share.shareCents)).toBe(true);
    expect(previewEnrollment({ ...expense, shares: after }, "new", true)).toHaveLength(4);
    expect(previewEnrollment(expense, "a", false)).toBeNull();
  }
  const solo = { id: "solo", paidBy: "a", amountCents: 1, shares: [{ memberId: "a", shareCents: 1 }] };
  expect(previewEnrollment(solo, "a", true)).toBeNull();
});

it("restores the same preview only for the original trip and actor", () => {
  const request = { tripId: "trip", actorId: "a", requestId: "attempt",
    changes: [{ expenseId: "cost", revision: 2, shares: { a: 0, b: 1 } }] };
  const raw = JSON.stringify(request);
  expect(restoreEnrollment(raw, "trip", "a")).toEqual(request);
  expect(restoreEnrollment(raw, "trip", "b")).toBeNull();
  expect(restoreEnrollment(raw, "other", "a")).toBeNull();
  expect(restoreEnrollment(JSON.stringify({ ...request, changes: [{ ...request.changes[0], shares: { a: -1 } }] }), "trip", "a")).toBeNull();
});

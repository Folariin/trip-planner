import { expect, it } from "vitest";
import { expenseRoster, restoreExpenseRequest } from "./expense-request";

it("holds a stale split for explicit review when a selected payer leaves", () => {
  const selected = ["owner", "guest"];
  expect(expenseRoster("guest", selected, ["owner", "new"])).toEqual({
    unavailableMembers: ["guest"],
    unavailablePayer: true,
    needsReview: true,
    eligibleSelection: ["owner"],
  });
  expect(selected).toEqual(["owner", "guest"]);
});

it("does not add new members or require a review for a non-selected departure", () => {
  expect(expenseRoster("owner", ["guest"], ["owner", "guest", "new"])).toMatchObject({
    needsReview: false, eligibleSelection: ["guest"],
  });
  expect(expenseRoster("owner", ["guest"], ["owner"])).toMatchObject({
    needsReview: true, unavailablePayer: false, eligibleSelection: [],
  });
});

it("never restores another trip or profile's pending expense", () => {
  const raw = JSON.stringify({ tripId: "trip", actorId: "actor", requestId: "same-request",
    title: "Cab", amountCents: 501, paidBy: "actor", memberIds: ["actor"], itemId: null });
  expect(restoreExpenseRequest(raw, "trip", "actor")?.requestId).toBe("same-request");
  expect(restoreExpenseRequest(raw, "other", "actor")).toBeNull();
  expect(restoreExpenseRequest(raw, "trip", "other")).toBeNull();
});

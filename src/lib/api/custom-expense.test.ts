import { expect, it } from "vitest";
import { customExpenseShares } from "./expense-request";

it("parses unequal shares and zero without rounding fractions of a cent", () => {
  expect(customExpenseShares(["one", "two", "three"], { one: "7.01", two: "0", three: "3.00" }))
    .toEqual({ valid: true, allocated: 1001, shares: [
      { user_id: "one", share_cents: 701 }, { user_id: "two", share_cents: 0 }, { user_id: "three", share_cents: 300 },
    ] });
  for (const value of ["", "-1", "1.001", "1e2", "1000000"]) {
    expect(customExpenseShares(["one"], { one: value }).valid).toBe(false);
  }
  expect(customExpenseShares(["one", "one"], { one: "1" }).valid).toBe(false);
});

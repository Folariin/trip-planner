import { describe, expect, it } from "vitest";
import { onSuccess } from "./effects";

describe("what happens after a successful write", () => {
  it("takes you to the new trip's People tab to invite friends", () => {
    expect(onSuccess.createTrip({ id: "t1" })).toEqual({ message: expect.any(String), navigate: "/trips/t1/people", refresh: true });
  });

  it("takes a new member to catch-up after joining", () => {
    expect(onSuccess.joinTrip({ tripId: "t1" }).navigate).toBe("/trips/t1/catch-up");
  });

  it("goes to Money after saving a cost, and to the plan after joining costs", () => {
    expect(onSuccess.createExpense("t1").navigate).toBe("/trips/t1/money");
    expect(onSuccess.joinExpenses("t1").navigate).toBe("/trips/t1/plan");
  });

  it("goes home after leaving or deleting a trip", () => {
    expect(onSuccess.leaveTrip().navigate).toBe("/");
    expect(onSuccess.deleteTrip().navigate).toBe("/");
  });

  it("stays put and refreshes for in-place changes", () => {
    for (const effect of [
      onSuccess.recordSettlement("Alex"),
      onSuccess.confirmSettlement(),
      onSuccess.cancelSettlement(),
      onSuccess.setParticipation(true),
      onSuccess.resetInviteCode(),
      onSuccess.linkEmail(),
      onSuccess.deleteItem(),
    ]) {
      expect(effect.navigate).toBeUndefined();
      expect(effect.refresh).toBe(true);
      expect(effect.message.length).toBeGreaterThan(0);
    }
  });

  it("defines an effect for every write in the API", async () => {
    const api = await import("./index");
    const writes = Object.keys(api).filter(
      (k) => !["IS_PREVIEW", "notImplemented"].includes(k) && !/^(get|list)/.test(k) && typeof (api as Record<string, unknown>)[k] === "function",
    );
    expect(writes.length).toBeGreaterThan(15);
    for (const w of writes) expect(Object.keys(onSuccess)).toContain(w);
  });
});

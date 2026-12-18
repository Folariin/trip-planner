import { describe, expect, it } from "vitest";
import { onSuccess } from "./effects";

describe("what happens after a successful write", () => {
  it("takes you to the new trip's People tab to invite friends", () => {
    expect(onSuccess.createTrip({ id: "t1" })).toEqual({ message: expect.any(String), navigate: "/trips/t1/people", refresh: true });
  });

  it("checks for catch-up content after joining", () => {
    expect(onSuccess.joinTrip({ tripId: "t1" }).navigate).toBe("/trips/t1/catch-up?joined=1");
  });

  it("goes to Money after saving a cost and refreshes after changing shares", () => {
    expect(onSuccess.createExpense("t1").navigate).toBe("/trips/t1/money");
    expect(onSuccess.writeExpenseEnrollment(false)).toMatchObject({ refresh: true });
  });

  it("refreshes after leaving and goes home after deleting a trip", () => {
    expect(onSuccess.writeTripMembership(false)).toMatchObject({ refresh: true });
    expect(onSuccess.deleteTrip().navigate).toBe("/");
  });

  it("stays put and refreshes for in-place changes", () => {
    for (const effect of [
      onSuccess.writeSettlement("record"),
      onSuccess.writeSettlement("confirm"),
      onSuccess.writeSettlement("cancel"),
      onSuccess.setParticipation(true),
      onSuccess.resetInviteCode(),
      onSuccess.linkEmail(),
      onSuccess.writeItem("delete"),
    ]) {
      expect(effect.navigate).toBeUndefined();
      expect(effect.refresh).toBe(true);
      expect(effect.message.length).toBeGreaterThan(0);
    }
  });

  it("defines an effect for every write in the API", async () => {
    const api = await import("./index");
    const writes = Object.keys(api).filter(
      (k) => !["isDemoMode", "notImplemented"].includes(k) && typeof (api as Record<string, unknown>)[k] === "function",
    );
    expect(writes).toContain("writeSettlement");
    for (const w of writes) expect(Object.keys(onSuccess)).toContain(w);
  });
});

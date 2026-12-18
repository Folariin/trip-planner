import { describe, expect, it } from "vitest";
import { activityCursor, activityTime, compareActivityCursors, describeActivity, shareChange, type TripActivityEvent } from "./tripActivity";

const event = (action: string, summary = "Recorded title", referenceId: string | null = "target"): TripActivityEvent => ({
  id: "1", action, summary, referenceId, actorId: "actor", at: "2026-12-17T01:02:03.123456+00:00", expenseSplit: null,
});
const names = new Map([["target", "Sam"], ["actor", "Alex"]]);

describe("activity formatting", () => {
  it.each([
    ["trip.created", "Created the trip"],
    ["invite.rotated", "Reset the invite link"],
    ["trip.updated", "Edited trip details"],
    ["member.joined", "Joined the trip"], ["member.left", "Left the trip"], ["member.rejoined", "Rejoined the trip"],
    ["item.created", "Added an itinerary item"], ["item.updated", "Edited an itinerary item"], ["item.deleted", "Deleted an itinerary item"],
    ["item.participation_changed", "Changed activity participation"],
    ["expense.created", "Recorded an expense"], ["expense.updated", "Edited an expense"], ["expense.deleted", "Deleted an expense"],
    ["expense.enrolled", "Joined an expense"], ["expense.joined", "Joined an expense"],
    ["expense.member_removed", "Removed a participant from an expense"],
    ["expense.participant_left", "Left the trip with a recorded expense share"],
  ])("formats %s from the stored event", (action, title) => {
    expect(describeActivity(event(action), names).title).toBe(title);
  });

  it("uses recorded statuses, roles and affected members without depending on live references", () => {
    expect(describeActivity(event("item.status_changed", "A marked trail marked booked"), names))
      .toMatchObject({ title: "Marked an itinerary item booked", detail: "A marked trail" });
    expect(describeActivity(event("item.status_changed", "Old status summary"), names).detail).toBe("Old status summary");
    expect(describeActivity(event("member.role_changed", "Role changed to organizer"), names).title).toBe("Made Sam an organizer");
    expect(describeActivity(event("member.role_changed", "Role changed to member", null), names).title)
      .toBe("Changed a member’s role to member");
    expect(describeActivity({ ...event("expense.unenrolled"), expenseSplit: {
      payer: "actor", member: "target", before: { target: 50 }, after: { actor: 50 },
    } }, names).title).toBe("Removed Sam from an expense");
    expect(describeActivity(event("expense.deleted", "Taxi before deletion", null), names).detail).toBe("Taxi before deletion");
  });

  it("distinguishes historical payment states and leaves unknown summaries as text", () => {
    expect(describeActivity(event("settlement.recorded", "Payment recorded"), names))
      .toMatchObject({ title: "Recorded an external payment", state: "Pending when recorded", detail: undefined });
    expect(describeActivity(event("settlement.confirmed", "Payment of 1.99"), names))
      .toMatchObject({ state: "Confirmed", detail: "Payment of 1.99" });
    expect(describeActivity(event("settlement.cancelled"), names).state).toBe("Cancelled");
    const text = "<img src=x onerror=alert(1)>";
    expect(describeActivity(event("future.event", text, null), names)).toMatchObject({ title: "Trip activity", detail: text });
  });

  it("keeps zero-cent shares and ignores missing or malformed snapshots", () => {
    expect(shareChange({ payer: "actor", member: "target", before: { actor: 101 }, after: { actor: 101, target: 0 } })?.after?.get("target")).toBe(0);
    expect(shareChange({ payer: "actor", member: "target", before: { target: 50 } })?.after).toBeNull();
    expect(shareChange({ payer: "actor", member: "target", before: { actor: -2 } })).toBeNull();
    expect(shareChange({ payer: "actor", member: "target", before: ["wrong"] })).toBeNull();
  });

  it("preserves the paging timestamp to microseconds and rejects malformed cursor input", () => {
    const at = event("trip.created").at;
    expect(activityCursor(at, "123")).toEqual({ at, id: 123 });
    expect(activityCursor(at, "0")).toEqual({ at, id: 0 });
    for (const id of ["00", "-1", "1,or", "1e2", "9007199254740993"]) expect(activityCursor(at, id)).toBeNull();
    expect(activityCursor("2026-12-17T01:02:03Z,or()", "1")).toBeNull();
  });

  it("orders creation by the full timestamp before applying the recorded ID tie-breaker", () => {
    const creation = activityCursor("2026-12-17T01:02:03.123456Z", "0")!;
    const older = activityCursor("2026-12-17T01:02:03.123455Z", "13")!;
    const tied = activityCursor("2026-12-16T19:02:03.123456-06:00", "12")!;
    expect([older, creation, tied].sort(compareActivityCursors)).toEqual([tied, creation, older]);
  });

  it("presents a relative label and an accessible absolute timestamp", () => {
    const { at } = event("trip.created");
    expect(activityTime(at, Date.parse(at) + 120_000)).toMatchObject({
      label: "2 minutes ago", absolute: expect.stringContaining("UTC"),
    });
    expect(activityTime(at, Date.parse(at) + 40 * 86400_000).label).toBe("1 month ago");
  });
});

import { expect, it } from "vitest";
import { restoreMembership } from "./tripMembership";

it("restores a revision-bound leave or role change for only the original trip and profile", () => {
  const original = { tripId: "trip", actorId: "actor", requestId: "receipt", revision: 2 };
  for (const request of [original, { ...original, targetUser: "member", role: "organizer" }]) {
    const raw = JSON.stringify(request);
    expect(restoreMembership(raw, "trip", "actor")).toEqual(request);
    expect(restoreMembership(raw, "other", "actor")).toBeNull();
    expect(restoreMembership(raw, "trip", "other")).toBeNull();
  }
  expect(restoreMembership(JSON.stringify({ ...original, role: "organizer" }), "trip", "actor")).toBeNull();
  expect(restoreMembership(JSON.stringify({ ...original, revision: 0 }), "trip", "actor")).toBeNull();
});

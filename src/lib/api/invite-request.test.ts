import { expect, it } from "vitest";
import { restoreInviteRotation, restoreJoinReceipt } from "./invite-request";

const tripId = "10000000-0000-0000-0000-000000000001";
const actorId = "20000000-0000-0000-0000-000000000001";
const requestId = "30000000-0000-0000-0000-000000000001";
it("recovers a rotation only for the original trip and profile without storing a credential", () => {
  const request = { tripId, actorId, requestId, revision: 2 };
  const raw = JSON.stringify(request);
  expect(restoreInviteRotation(raw, tripId, actorId)).toEqual(request);
  expect(restoreInviteRotation(raw, tripId, requestId)).toBeNull();
  expect(restoreInviteRotation(raw, requestId, actorId)).toBeNull();
  expect(restoreInviteRotation(JSON.stringify({ ...request, revision: -1 }), tripId, actorId)).toBeNull();
});

it("requires an original actor and saved ID to recover an expired join", () => {
  const raw = JSON.stringify({ requestId, name: "Guest" });
  expect(restoreJoinReceipt(raw, actorId)).toEqual({ actorId, requestId, name: "Guest" });
  expect(restoreJoinReceipt(raw, null)).toBeNull();
  expect(restoreJoinReceipt('{"requestId":"bad"}', actorId)).toBeNull();
});

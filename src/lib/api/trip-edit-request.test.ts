import { expect, it } from "vitest";
import { restoreTripEdit, type TripEditRequest } from "./trip-edit-request";

it("restores the original actor, trip, revision and payload and rejects another context", () => {
  const request: TripEditRequest = {
    tripId: "10000000-0000-0000-0000-000000000001",
    actorId: "20000000-0000-0000-0000-000000000001",
    requestId: "30000000-0000-0000-0000-000000000001",
    revision: 2, input: { name: "Revised trip", destination: "Paris", currency: "EUR" },
  };
  const raw = JSON.stringify(request);
  expect(restoreTripEdit(raw, request.tripId, request.actorId)).toEqual(request);
  expect(restoreTripEdit(raw, request.tripId, "another actor")).toBeNull();
  expect(restoreTripEdit(raw, "another trip", request.actorId)).toBeNull();
  expect(restoreTripEdit(JSON.stringify({ ...request, revision: null }), request.tripId, request.actorId)).toBeNull();
  expect(restoreTripEdit("{", request.tripId, request.actorId)).toBeNull();
});

import { afterEach, expect, it, vi } from "vitest";
import {
  decodeTripRequest, encodeTripRequest, saveTripRequest, subscribeToTripRequest, tripRequestSnapshot,
} from "./trip-request";

const request = {
  id: "00000000-0000-0000-0000-000000000001",
  ownerId: "00000000-0000-0000-0000-000000000002",
  draft: { name: "Porto", destination: "Portugal", currency: "EUR", startDate: "2027-04-05", endDate: "2027-04-07" },
};

afterEach(() => vi.unstubAllGlobals());

it("restores the submitted payload and ID without replacing them", () => {
  const entries = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => entries.set(key, value),
    getItem: (key: string) => entries.get(key) ?? null,
    removeItem: (key: string) => entries.delete(key),
  });
  vi.stubGlobal("window", new EventTarget());
  const notify = vi.fn();
  const unsubscribe = subscribeToTripRequest(notify);
  saveTripRequest(request);

  const afterReload = decodeTripRequest(tripRequestSnapshot());
  expect(afterReload).toEqual(request);
  expect(afterReload).not.toBe(request);
  expect(notify).toHaveBeenCalledOnce();

  saveTripRequest(null);
  expect(decodeTripRequest(tripRequestSnapshot())).toBeNull();
  expect(notify).toHaveBeenCalledTimes(2);
  const next = { ...request, id: "00000000-0000-0000-0000-000000000003", draft: { ...request.draft, name: "New trip" } };
  saveTripRequest(next);
  expect(decodeTripRequest(tripRequestSnapshot())).toEqual(next);
  expect(decodeTripRequest(tripRequestSnapshot())?.id).not.toBe(request.id);
  saveTripRequest(null);
  unsubscribe();
});

it("accepts the original storage format and ignores invalid entries", () => {
  expect(decodeTripRequest(JSON.stringify({ id: request.id, payload: JSON.stringify(request.draft) })))
    .toEqual({ ...request, ownerId: null });
  expect(decodeTripRequest(encodeTripRequest({ ...request, id: "invalid" }))).toBeNull();
  expect(decodeTripRequest('{"id":"00000000-0000-0000-0000-000000000001","payload":"false"}')).toBeNull();
  const legacyPayload = { ...request, draft: { ...request.draft, destination: "A".repeat(121) } };
  expect(decodeTripRequest(encodeTripRequest(legacyPayload))).toEqual(legacyPayload);
  expect(decodeTripRequest("{corrupt")).toBeNull();
});

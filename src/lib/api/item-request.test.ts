import { expect, it, vi } from "vitest";
import type { ItemMutation } from "./item-input";
import { attemptItemRequest } from "./item-request";

const request = { tripId: "trip", actorId: "actor", requestId: "request",
  item: { title: "Hike", type: "activity", status: "proposed" } } satisfies ItemMutation;

it.each(["forbidden", "unauthenticated", "rate_limited", "conflict"] as const)(
  "keeps an uncertain request after a %s response on retry",
  async (code) => {
    const store = vi.fn();
    await attemptItemRequest(request, true, async () => ({ ok: false, error: { code, message: code } }), store);
    expect(store).toHaveBeenCalledExactlyOnceWith(request);
  },
);

it("releases a known first failure and a positively acknowledged retry", async () => {
  const store = vi.fn();
  await attemptItemRequest(request, false, async () => ({ ok: false, error: { code: "invalid", message: "Invalid" } }), store);
  expect(store.mock.calls).toEqual([[request], [null]]);
  store.mockClear();
  await attemptItemRequest(request, true, async () => ({ ok: true, data: { id: "item" } }), store);
  expect(store.mock.calls).toEqual([[request], [null]]);
});

import { expect, it, vi } from "vitest";
import type { ItemMutation } from "./item-input";
import { attemptItemRequest, pendingItemLabel, pendingItemMessage, restorePendingItemRequest } from "./item-request";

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

it("keeps the delete title across reload while retrying the original mutation only", async () => {
  const deletion = { tripId: "trip", actorId: "actor", requestId: "delete", itemId: "item", revision: 4, item: null } satisfies ItemMutation;
  const pending = restorePendingItemRequest(JSON.stringify({ request: deletion, title: "Museum" }), "trip", "actor");
  expect(pending).not.toBeNull();
  expect(pendingItemLabel(pending!)).toBe("Delete “Museum”");
  const write = vi.fn().mockResolvedValue({ ok: true, data: { id: "item" } });
  await attemptItemRequest(pending!.request, true, write, vi.fn());
  expect(write).toHaveBeenCalledExactlyOnceWith(deletion);
});

it("restores older create records, identifies edits and respects trip and actor boundaries", () => {
  const stored = JSON.stringify(request);
  expect(pendingItemLabel(restorePendingItemRequest(stored, "trip", "actor")!)).toBe("Add “Hike”");
  const edit = { ...request, itemId: "item", revision: 1 };
  expect(pendingItemLabel({ request: edit })).toBe("Edit “Hike”");
  expect(restorePendingItemRequest(stored, "trip", "different actor")).toBeNull();
  expect(restorePendingItemRequest(stored, "different trip", "actor")).toBeNull();
});

it("explains that a former member cannot confirm an already-submitted change", () => {
  expect(pendingItemMessage(false, false)).toContain("Only active trip members can confirm");
  expect(pendingItemMessage(false, false)).toContain("may already have gone through");
});

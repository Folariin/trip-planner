import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { paymentAmount, restoreSettlementRequest } from "./settlement-request";

it("preserves cents exactly and refuses invalid or excessive payment amounts", () => {
  expect(paymentAmount("19.01", 1901)).toBe(1901);
  expect(paymentAmount("0.01", 1)).toBe(1);
  for (const amount of ["", "0", "-1.00", "2.001", "19.02", "1e2"]) expect(paymentAmount(amount, 1901)).toBeNull();
});

it("restores the exact request only in the same trip and original session", () => {
  const trip = randomUUID(), actor = randomUUID();
  const record = { tripId: trip, actorId: actor, requestId: randomUUID(),
    operation: "record", toUser: randomUUID(), amountCents: 201 };
  for (const request of [record, { ...record, operation: "cancel", settlementId: randomUUID() }]) {
    const raw = JSON.stringify(request);
    expect(restoreSettlementRequest(raw, trip, actor)).toEqual(request);
    expect(restoreSettlementRequest(raw, trip, randomUUID())).toBeNull();
    expect(restoreSettlementRequest(raw, randomUUID(), actor)).toBeNull();
  }
  expect(restoreSettlementRequest(JSON.stringify({ ...record, amountCents: -1 }), trip, actor)).toBeNull();
});

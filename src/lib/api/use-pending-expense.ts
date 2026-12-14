"use client";

import { useSyncExternalStore } from "react";
import { restoreExpenseRequest, type ExpenseRequest } from "./expense-request";

const REQUEST_CHANGED = "expense-request-changed";
const noRequest = () => "";
function subscribe(onChange: () => void) {
  window.addEventListener(REQUEST_CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(REQUEST_CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function usePendingExpense(tripId: string, actorId: string) {
  const key = `expense-request:${tripId}:${actorId}`;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, noRequest);
  const pending = restoreExpenseRequest(raw, tripId, actorId);

  function storeRequest(request: ExpenseRequest | null) {
    if (request) sessionStorage.setItem(key, JSON.stringify(request));
    else sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(REQUEST_CHANGED));
  }

  return { pending, storeRequest };
}

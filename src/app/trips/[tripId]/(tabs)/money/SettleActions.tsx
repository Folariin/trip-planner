"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@/components/useMutation";
import { onSuccess } from "@/lib/api/effects";
import { writeSettlement } from "@/lib/api";
import { MAX_SETTLEMENT_CENTS, paymentAmount, restoreSettlementRequest, type SettlementRequest } from "@/lib/api/settlement-request";
import type { TripSettlement } from "@/lib/api/types";
import type { Settlement } from "@/lib/balances";
import { formatMoney } from "@/lib/format";

const updated = "settlement-request-updated";
const empty = () => "";
function subscribe(listener: () => void) {
  window.addEventListener(updated, listener);
  return () => window.removeEventListener(updated, listener);
}

export function SettleActions({ tripId, actorId, enabled, currency, names, credits, payments, history, settled, emptyLedger, scopedOffer }: {
  tripId: string;
  actorId: string;
  enabled: boolean;
  currency: string;
  names: Record<string, string>;
  credits: Record<string, number>;
  payments: Settlement[];
  history: TripSettlement[];
  settled: boolean;
  emptyLedger: boolean;
  scopedOffer?: boolean;
}) {
  const key = `settlement-request:${tripId}:${actorId}`;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, empty);
  const pending = restoreSettlementRequest(raw, tripId, actorId);
  const { run, busy } = useMutation();
  const router = useRouter();
  const [recipient, selectRecipient] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const selected = payments.find((payment) => payment.from === actorId && payment.to === recipient);
  const incoming = new Map<string, number>();
  for (const payment of history) {
    if (!payment.confirmedAt && !payment.cancelledAt) incoming.set(payment.to, (incoming.get(payment.to) ?? 0) + payment.amountCents);
  }
  const recordingLimit = (payment: Settlement) => Math.max(0, Math.min(
    payment.amountCents, MAX_SETTLEMENT_CENTS, scopedOffer ? payment.amountCents : (credits[payment.to] ?? 0) - (incoming.get(payment.to) ?? 0),
  ));
  const limit = selected ? recordingLimit(selected) : 0;
  const cents = paymentAmount(amount, limit);
  const money = (value: number) => formatMoney(value, currency);
  const name = (id: string) => names[id] ?? "Former member";
  const identity = () => ({ tripId, actorId, requestId: crypto.randomUUID() });

  function store(request: SettlementRequest | null) {
    if (request) sessionStorage.setItem(key, JSON.stringify(request));
    else sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(updated));
  }

  async function submit(request: SettlementRequest, retry = false) {
    if (!enabled || (pending && !retry)) return;
    setError("");
    const saved = await run(async () => {
      try { store(request); } catch {
        const message = "This browser could not store the request for recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      const result = await writeSettlement(request);
      if (result.ok || !retry) store(null);
      if (!result.ok) {
        setError(result.error.message);
        router.refresh();
      }
      return result;
    }, () => onSuccess.writeSettlement(request.operation));
    if (saved) selectRecipient(null);
  }

  const historyByDate = [...history].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id));
  const card = "flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5";
  const heading = "text-xs font-semibold tracking-wider text-muted uppercase";
  return (
    <>
      <section aria-labelledby="settle-up-heading" className={card}>
        <h2 id="settle-up-heading" className={heading}>Settle-up suggestions</h2>
        <p className="text-sm text-muted">Record payments you already made outside the app. No money moves here.</p>
        {error && <p role="alert" className="text-sm text-owe">{error}</p>}
        {pending && (
          <div className="grid gap-2 rounded-xl border-2 border-brand p-3">
            <p className="font-semibold">Unresolved payment request</p>
            <p className="text-sm">{pending.operation === "record"
              ? `Record ${money(pending.amountCents)} to ${name(pending.toUser)}`
              : pending.operation === "confirm" ? "Confirm receipt" : "Cancel payment"}</p>
            <p className="text-sm">Check the history before making another request. Retry sends the same request again.</p>
            <button type="button" disabled={busy || !enabled} onClick={() => void submit(pending, true)}>Retry payment request</button>
            <button type="button" disabled={busy} onClick={() => {
              if (window.confirm("Dismiss recovery? A change already recorded will remain in the payment history.")) store(null);
            }}>Dismiss recovery</button>
          </div>
        )}
        {payments.length === 0 ? (
          <p className="text-sm text-muted">{scopedOffer ? (settled ? "Your confirmed balance is settled." : "There’s no additional payment for you to record right now.")
            : emptyLedger ? "No expenses yet. Everyone is settled." : settled ? "Everyone is settled." : "Waiting for pending payments to be resolved."}</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {payments.map((payment) => (
              <li key={`${payment.from}:${payment.to}`} className="py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 wrap-anywhere text-sm">{name(payment.from)} pays {name(payment.to)}</span>
                  <strong className="shrink-0 text-sm">{money(payment.amountCents)}</strong>
                </div>
                {enabled && payment.from === actorId && <button type="button" disabled={busy || !!pending || recordingLimit(payment) === 0}
                  className="min-h-11 text-sm font-semibold text-brand" onClick={() => {
                    selectRecipient(payment.to);
                    setAmount((recordingLimit(payment) / 100).toFixed(2));
                    setSent(false);
                  }}>Record payment to {name(payment.to)}</button>}
                {enabled && payment.from === actorId && recordingLimit(payment) === 0 &&
                  <p className="text-sm text-muted">This recipient’s outstanding credit is covered by pending payments.</p>}
              </li>
            ))}
          </ul>
        )}
        {recipient && !pending && (
          <form aria-label="Record a payment" className="grid gap-3 rounded-xl border border-line p-3" onSubmit={(event) => {
            event.preventDefault();
            if (sent && cents !== null) void submit({ ...identity(), operation: "record", toUser: recipient, amountCents: cents });
          }}>
            <p className="font-semibold">Payment to {name(recipient)}</p>
            {selected ? <p className="text-sm text-muted">Available to record: {money(limit)}</p>
              : <p className="text-sm text-owe">This suggestion changed. Review the updated balances.</p>}
            <label className="grid gap-1 text-sm">Payment amount
              <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)}
                className="min-h-11 rounded-xl border border-line px-3" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sent} onChange={(event) => setSent(event.target.checked)} />
              I sent this payment outside the app
            </label>
            <button type="submit" disabled={busy || !sent || cents === null} className="min-h-11 rounded-xl bg-ink font-semibold text-white disabled:opacity-40">Record payment</button>
            <button type="button" onClick={() => selectRecipient(null)}>Close payment form</button>
          </form>
        )}
      </section>

      <section aria-labelledby="settlement-history-heading" className={card}>
        <h2 id="settlement-history-heading" className={heading}>Payment history</h2>
        <p className="text-sm text-muted">Pending payments reduce suggestions for the sender. Only confirmed payments change balances.</p>
        {historyByDate.length === 0 ? <p className="text-sm text-muted">No payments recorded yet.</p> : (
          <ul className="divide-y divide-line-soft">
            {historyByDate.map((payment) => {
              const state = payment.cancelledAt ? "Cancelled" : payment.confirmedAt ? "Confirmed" : "Pending";
              return (
                <li key={payment.id} className="grid gap-1 py-2 text-sm">
                  <p>{name(payment.from)} to {name(payment.to)} · <strong>{money(payment.amountCents)}</strong> · {state}</p>
                  {payment.createdAt && <time className="text-xs text-muted" dateTime={payment.createdAt}>{payment.createdAt.slice(0, 10)}</time>}
                  {enabled && state === "Pending" && (actorId === payment.from || actorId === payment.to) && (
                    <div className="flex flex-wrap gap-4">
                      {actorId === payment.to && <button type="button" disabled={busy || !!pending}
                        className="min-h-11 font-semibold text-brand"
                        onClick={() => { if (window.confirm("Confirm you received this payment?"))
                          void submit({ ...identity(), operation: "confirm", settlementId: payment.id }); }}>Confirm receipt</button>}
                      <button type="button" disabled={busy || !!pending} className="min-h-11 font-semibold text-owe"
                        onClick={() => { if (window.confirm("Cancel this payment record? This does not return any money."))
                          void submit({ ...identity(), operation: "cancel", settlementId: payment.id }); }}>Cancel payment</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

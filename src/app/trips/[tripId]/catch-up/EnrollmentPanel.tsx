"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@/components/useMutation";
import { writeExpenseEnrollment, type TripExpense } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { MAX_ENROLLMENT_BATCH, restoreEnrollment, shareMap, type EnrollmentChange, type EnrollmentRequest } from "@/lib/expenseEnrollment";
import { formatMoney } from "@/lib/format";

const eventName = "expense-enrollment-recovery";
const empty = () => "";
function subscribe(callback: () => void) {
  window.addEventListener(eventName, callback);
  return () => window.removeEventListener(eventName, callback);
}

export type ExpensePreview = { expense: TripExpense; after: TripExpense["shares"]; removeUser?: string };
function prepare({expense, after}: ExpensePreview): EnrollmentChange {
  return { expenseId: expense.id, revision: expense.revision!, shares: shareMap(after) };
}

export function EnrollmentPanel({ tripId, actorId, previews, names, currency, enabled, removalRequested }: {
  tripId: string; actorId: string; previews: ExpensePreview[]; names: Record<string, string>; currency: string;
  enabled: boolean; removalRequested: boolean;
}) {
  const key = `expense-enrollment:${tripId}:${actorId}`;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, empty);
  const pending = restoreEnrollment(raw, tripId, actorId);
  const [selected, select] = useState<EnrollmentChange[]>([]);
  const [error, setError] = useState("");
  const { run, busy } = useMutation();
  const router = useRouter();
  const money = (cents: number) => formatMoney(cents, currency);
  const name = (id: string) => names[id] ?? "Former member";
  const stale = selected.some((change) => !previews.some((candidate) =>
    JSON.stringify(prepare(candidate)) === JSON.stringify(change)));
  const removal = previews.find((preview) => preview.removeUser);
  const total = selected.reduce((sum, change) => sum + (change.shares[actorId] ?? 0), 0);
  function store(request: EnrollmentRequest | null) {
    if (request) sessionStorage.setItem(key, JSON.stringify(request));
    else sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(eventName));
  }

  async function submit(request: EnrollmentRequest, retry = false) {
    if ((!enabled && !retry) || (pending && !retry)) return;
    setError("");
    const saved = await run(async () => {
      try { store(request); } catch {
        const message = "This browser could not save the request for recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      const result = await writeExpenseEnrollment(request);
      if (result.ok || !retry) store(null);
      if (!result.ok) {
        setError(result.error.message);
        router.refresh();
      }
      return result;
    }, () => onSuccess.writeExpenseEnrollment(!!request.removeUser));
    if (saved) select([]);
  }

  return (
    <section aria-labelledby="split-preview" className="grid gap-3">
      <h2 id="split-preview" className="text-lg font-bold">{removalRequested ? "Review removal" : "Preview joining equal splits"}</h2>
      {error && <p role="alert" className="text-sm text-owe">{error}</p>}
      {pending && <div className="grid gap-2 rounded-xl border border-brand p-3">
        <p className="font-semibold">Unresolved expense share request</p>
        <p className="text-sm">Check the recorded shares before making another change. A retry sends the original request.</p>
        <button type="button" disabled={busy} className="min-h-11 font-semibold text-brand" onClick={() => void submit(pending, true)}>Retry share request</button>
        <button type="button" disabled={busy} className="min-h-11" onClick={() => {
          if (window.confirm("Dismiss recovery? Any share changes already recorded will remain.")) store(null);
        }}>Dismiss recovery</button>
      </div>}
      {!previews.length && <p className="text-sm text-muted">{removalRequested
        ? "Removal is no longer available for this split. Review the current expense in Money."
        : "There are no eligible equal splits to preview."}</p>}
      {previews.map(({ expense, after, removeUser }) => {
        const before = shareMap(expense.shares), next = shareMap(after);
        const ids = [...new Set([...expense.shares.map((share) => share.memberId), ...after.map((share) => share.memberId)])];
        const chosen = selected.some((change) => change.expenseId === expense.id);
        return (
          <article key={expense.id} className="grid gap-2 rounded-2xl border border-line bg-surface p-4">
            <h3 className="font-semibold wrap-anywhere">{expense.title}</h3>
            {removeUser && <p className="text-sm">Remove {name(removeUser)} and redistribute their share among the remaining participants.</p>}
            {!removeUser && <p className="text-sm">Your hypothetical share: <strong>{money(next[actorId])}</strong></p>}
            <details open={!!removeUser || chosen}>
              <summary className="cursor-pointer text-sm font-semibold">View before and after shares</summary>
              <ul className="mt-2 grid gap-1 text-sm">
                {ids.map((id) => <li key={id}>{name(id)} · {id in before ? money(before[id]) : "No recorded share"} recorded → {id in next ? money(next[id]) : "Removed"} hypothetical</li>)}
              </ul>
            </details>
            {enabled && !removeUser && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={chosen} disabled={busy || !!pending || expense.revision === undefined || (!chosen && selected.length >= MAX_ENROLLMENT_BATCH)}
                onChange={() => select(chosen ? selected.filter((change) => change.expenseId !== expense.id)
                  : [...selected, prepare({expense, after})])} />
              Select {expense.title}
            </label>}
          </article>
        );
      })}
      {stale && <p role="alert" className="text-sm text-owe">A selected split changed. Clear the selection and review it again.</p>}
      {selected.length > 0 && <div className="grid gap-2 rounded-2xl bg-brand-soft p-4">
        <p>Additional recorded shares if confirmed: <strong>{money(total)}</strong></p>
        <p className="text-sm">All selected expenses update together. If one split changed, nothing is saved.</p>
        <button type="button" disabled={stale || busy || !!pending || !enabled}
          className="min-h-12 rounded-xl bg-ink font-semibold text-white disabled:opacity-40" onClick={() => void submit({
            tripId, actorId, requestId: crypto.randomUUID(), changes: selected,
          })}>Confirm selected expenses</button>
        <button type="button" disabled={busy} className="min-h-11" onClick={() => select([])}>Clear selection</button>
      </div>}
      {removal?.removeUser && enabled && !pending && <button type="button" disabled={busy}
        className="min-h-12 rounded-xl bg-owe-soft font-semibold text-owe" onClick={() => {
          if (!window.confirm("Confirm this removal and redistribution of recorded shares?")) return;
          void submit({ tripId, actorId, requestId: crypto.randomUUID(), changes: [prepare(removal)], removeUser: removal.removeUser });
        }}>Confirm removal</button>}
      {busy && <p role="status" className="text-sm text-muted">Saving expense shares…</p>}
    </section>
  );
}

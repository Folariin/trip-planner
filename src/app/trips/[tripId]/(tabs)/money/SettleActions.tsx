"use client";

import { useMutation } from "@/components/useMutation";
import { cancelSettlement, confirmSettlement, recordSettlement } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";

export function SettleCard({
  tripId,
  toId,
  toName,
  amountCents,
  amountLabel,
  canRecord,
}: {
  tripId: string;
  toId: string;
  toName: string;
  amountCents: number;
  amountLabel: string;
  canRecord: boolean;
}) {
  const { run, busy } = useMutation();

  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-owe-soft p-5">
      <div>
        <p className="text-sm font-semibold text-owe">You owe {toName}</p>
        <p className="font-display text-5xl font-bold tracking-tight text-ink">{amountLabel}</p>
        {canRecord && <p className="mt-1 text-sm text-ink-soft">Pay them however you usually do, then let them know here.</p>}
      </div>
      {canRecord && <button
        type="button"
        onClick={() => run(() => recordSettlement(tripId, toId, amountCents), () => onSuccess.recordSettlement(toName))}
        disabled={busy}
        className="h-12 rounded-2xl bg-ink font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Saving…" : `I paid ${toName}`}
      </button>}
    </section>
  );
}

/** Shown instead of "You owe" when I've already sent everything and it's waiting for confirmation. */
export function WaitingCard({ text }: { text: string }) {
  return (
    <section className="flex flex-col gap-1 rounded-3xl border-2 border-dashed border-muted bg-surface p-5">
      <p className="text-sm font-semibold text-muted">Waiting for confirmation</p>
      <p className="font-display text-2xl font-bold">You sent {text}</p>
      <p className="text-sm text-muted">Nothing else to pay once they confirm.</p>
    </section>
  );
}

export function PendingPayment({
  settlementId,
  otherName,
  label,
  canConfirm,
  canCancel,
}: {
  settlementId: string;
  otherName: string;
  label: string;
  canConfirm: boolean;
  canCancel: boolean;
}) {
  const { run, busy } = useMutation();
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-muted bg-surface px-4 py-3">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex shrink-0 gap-2">
        {canConfirm && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => confirmSettlement(settlementId), () => onSuccess.confirmSettlement())}
            className="h-10 rounded-xl bg-brand px-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            Confirm
          </button>
        )}
        {canCancel && (
          <button
            type="button"
            disabled={busy}
            aria-label={`Cancel payment with ${otherName}`}
            onClick={() => run(() => cancelSettlement(settlementId), () => onSuccess.cancelSettlement())}
            className="h-10 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
        )}
        {!canConfirm && !canCancel && <span className="text-xs font-semibold text-muted">Pending</span>}
      </div>
    </div>
  );
}

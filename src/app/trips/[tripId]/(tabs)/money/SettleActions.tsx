"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { cancelSettlement, confirmSettlement, recordSettlement } from "@/lib/api";

export function SettleCard({
  tripId,
  toId,
  toName,
  amountCents,
  amountLabel,
}: {
  tripId: string;
  toId: string;
  toName: string;
  amountCents: number;
  amountLabel: string;
}) {
  const { showResult } = useToast();
  const [busy, setBusy] = useState(false);

  async function paid() {
    setBusy(true);
    showResult(await recordSettlement(tripId, toId, amountCents), `Sent to ${toName} to confirm`);
    setBusy(false);
  }

  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-owe-soft p-5">
      <div>
        <p className="text-sm font-semibold text-owe">You owe {toName}</p>
        <p className="font-display text-5xl font-bold tracking-tight text-ink">{amountLabel}</p>
        <p className="mt-1 text-sm text-ink-soft">Pay them however you usually do, then let them know here.</p>
      </div>
      <button type="button" onClick={paid} disabled={busy} className="h-12 rounded-2xl bg-ink font-semibold text-white disabled:opacity-60">
        I paid {toName}
      </button>
    </section>
  );
}

export function PendingPayment({
  settlementId,
  label,
  canConfirm,
  canCancel,
}: {
  settlementId: string;
  label: string;
  canConfirm: boolean;
  canCancel: boolean;
}) {
  const { showResult } = useToast();
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-muted bg-surface px-4 py-3">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex shrink-0 gap-2">
        {canConfirm && (
          <button
            type="button"
            onClick={async () => showResult(await confirmSettlement(settlementId), "Payment confirmed")}
            className="h-10 rounded-xl bg-brand px-3 text-sm font-semibold text-white"
          >
            Confirm
          </button>
        )}
        {canCancel && (
          <button
            type="button"
            onClick={async () => showResult(await cancelSettlement(settlementId), "Payment cancelled")}
            className="h-10 rounded-xl border border-line px-3 text-sm font-semibold"
          >
            Cancel
          </button>
        )}
        {!canConfirm && !canCancel && <span className="text-xs text-muted">Pending</span>}
      </div>
    </div>
  );
}

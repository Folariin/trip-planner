"use client";

import Link from "next/link";
import { usePendingExpense } from "@/lib/api/use-pending-expense";
import { formatMoney } from "@/lib/format";

export function PendingExpenseNotice({ tripId, actorId, currency }: {
  tripId: string;
  actorId: string;
  currency: string;
}) {
  const { pending } = usePendingExpense(tripId, actorId);
  if (!pending) return null;

  return (
    <section aria-label="Unresolved expense" className="grid gap-2 rounded-2xl border-2 border-brand bg-brand-soft p-4">
      <p role="status" className="font-semibold">Unresolved expense · {pending.operation === "update" ? "Edit " : pending.operation === "delete" ? "Delete " : ""}{pending.title} · {formatMoney(pending.amountCents, currency)}</p>
      <p className="text-sm">This expense may already be recorded. Open recovery to check the request.</p>
      <Link href={`/trips/${tripId}/add-cost${pending.expenseId ? "?expense=" + pending.expenseId : ""}`} className="min-h-10 content-center font-semibold text-brand">Open expense recovery</Link>
    </section>
  );
}

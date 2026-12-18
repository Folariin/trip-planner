import { canManageExpense } from "@/lib/api/expense-request";
import { PendingExpenseNotice } from "@/components/PendingExpenseNotice";
import { isDemoMode } from "@/lib/config";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, isConnected, listExpenses, listItems, listSettlements } from "@/lib/api/server";
import { shareOf } from "@/lib/balances";
import { computeBudget } from "@/lib/budget";
import { formatMoney } from "@/lib/format";
import { EnrollmentNotices } from "./EnrollmentNotices";
import { canRemoveShare } from "@/lib/expenseEnrollment";
import { BalanceSummary } from "./BalanceSummary";

export default async function MoneyPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, settlements, me] = await Promise.all([
    getTrip(tripId), listItems(tripId), listExpenses(tripId), listSettlements(tripId), requireCurrentUser(),
  ]);
  if (!trip) notFound();

  const canAddCost = !isDemoMode() && isConnected("expenses") && trip.members.some((m) => m.id === me.id && m.status === "active");
  const cur = trip.currency;
  const name = (id: string) => (id === me.id ? "You" : trip.members.find((m) => m.id === id)?.displayName ?? "Someone");
  const activeIds = trip.members.filter((m) => m.status === "active").map((m) => m.id);
  const viewer = trip.members.find((member) => member.id === me.id);
  const active = new Set(activeIds);
  const budget = computeBudget(me.id, activeIds, items, expenses);

  return (
    <>
      {!isDemoMode() && <PendingExpenseNotice key={me.id} tripId={trip.id} actorId={me.id} currency={trip.currency} />}
      {viewer?.status === "left" && <p className="rounded-xl bg-brand-soft p-3 text-sm">You’ve left this trip. Your recorded balances and settlement actions remain available.</p>}
      {!isDemoMode() && viewer && <EnrollmentNotices trip={trip} viewer={viewer} expenses={expenses} />}
      <BalanceSummary tripId={trip.id} settlementsEnabled={!isDemoMode() && isConnected("settlements")} members={trip.members} expenses={expenses} settlements={settlements}
        viewerId={me.id} currency={cur} />

      {/* Budget: estimates vs. actual spending (US-19, US-25, US-28) */}
      <section aria-labelledby="budget-heading" className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
        <h2 id="budget-heading" className="text-xs font-semibold tracking-wider text-muted uppercase">Trip budget</h2>
        <div className="grid grid-cols-2 gap-4">
          <Figure label="Estimated trip cost" value={formatMoney(budget.estimatedTotalCents, cur)} />
          <Figure label="Your estimated total" value={formatMoney(budget.myEstimateCents, cur)} />
        </div>
        <div>
          <div className="flex justify-between text-sm">
            <span className="font-semibold">{formatMoney(budget.spentCents, cur)} spent</span>
            <span className="text-muted">{budget.percentSpent}% of estimate</span>
          </div>
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-line" role="img" aria-label={`${budget.percentSpent}% of the estimate has been spent`}>
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, budget.percentSpent)}%` }} />
          </div>
        </div>
        {budget.unestimatedCount > 0 && (
          <p className="text-sm text-muted">
            {budget.unestimatedCount} planned {budget.unestimatedCount === 1 ? "item has" : "items have"} no estimate yet, so the
            total may be low. Free items are already counted as $0.
          </p>
        )}
        {budget.unallocatedEstimateCents > 0 && (
          <p className="text-sm text-muted">{formatMoney(budget.unallocatedEstimateCents, cur)} has no participants to split it between.</p>
        )}
        {budget.proposedCents > 0 && (
          <p className="text-sm text-muted">
            Ideas not yet planned would add about <span className="font-semibold text-ink">{formatMoney(budget.proposedCents, cur)}</span>.
          </p>
        )}
      </section>

      <section aria-labelledby="costs-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 id="costs-heading" className="text-xs font-semibold tracking-wider text-muted uppercase">Costs ({expenses.length})</h2>
          {canAddCost && <Link href={`/trips/${trip.id}/add-cost`} className="flex h-10 items-center gap-1 text-sm font-semibold text-brand">
            <Icon name="plus" size={16} /> Add a cost
          </Link>}
        </div>
        <ul className="divide-y divide-line-soft rounded-2xl border border-line bg-surface px-4">
          {expenses.map((e) => {
            // null = not in this cost; 0 = in it, with a share that rounded to nothing
            const mine = shareOf(e, me.id);
            return (
              <li key={e.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{e.title}</p>
                  <p className="text-sm text-muted">
                    {formatMoney(e.amountCents, cur)} · paid by {name(e.paidBy)} · {e.shares.length} people
                  </p>
                  {e.createdBy !== e.paidBy && <p className="text-sm text-muted">
                    Recorded by {trip.members.find((member) => member.id === e.createdBy)?.displayName ?? "a former member"}
                  </p>}
                  {canAddCost && viewer && e.shares.length > 1 && canRemoveShare(e, viewer, active, e.shares[0].memberId) && (
                    <details className="mt-1 text-sm">
                      <summary className="cursor-pointer font-semibold text-brand">Review participant removal</summary>
                      <ul className="grid">
                        {e.shares.map((share) => <li key={share.memberId}><Link className="inline-flex min-h-11 items-center"
                          href={`/trips/${trip.id}/catch-up?remove=${e.id}&member=${share.memberId}&revision=${e.revision}`}>Review removing {name(share.memberId)}</Link></li>)}
                      </ul>
                    </details>
                  )}
                  {canAddCost && canManageExpense(trip, me.id, e) && (
                    <Link href={`/trips/${trip.id}/add-cost?expense=${e.id}`} aria-label={`Edit ${e.title}`}
                      className="inline-flex min-h-10 items-center font-semibold text-brand">Edit cost</Link>
                  )}
                </div>
                {mine === null ? (
                  <span className="shrink-0 text-sm text-muted">Not in</span>
                ) : (
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-bold">{formatMoney(mine, cur)}</span>
                    {mine === 0 && <span className="block text-[11px] text-muted">you’re in, $0 share</span>}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display text-2xl font-bold">{value}</p>
    </div>
  );
}

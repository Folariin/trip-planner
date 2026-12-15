import { canManageExpense } from "@/lib/api/expense-request";
import { PendingExpenseNotice } from "@/components/PendingExpenseNotice";
import { isDemoMode } from "@/lib/config";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, isConnected, listExpenses, listItems, listSettlements } from "@/lib/api/server";
import { computeBalances, settleUpWithPending, shareOf } from "@/lib/balances";
import { computeBudget } from "@/lib/budget";
import { formatMoney } from "@/lib/format";
import { PendingPayment, SettleCard, WaitingCard } from "./SettleActions";

export default async function MoneyPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, settlements, me] = await Promise.all([
    getTrip(tripId), listItems(tripId), listExpenses(tripId), listSettlements(tripId), requireCurrentUser(),
  ]);
  if (!trip) notFound();

  const canSettle = isConnected("settlements");
  const canAddCost = !isDemoMode() && isConnected("expenses") && trip.members.some((m) => m.id === me.id && m.status === "active");
  const cur = trip.currency;
  const name = (id: string) => (id === me.id ? "You" : trip.members.find((m) => m.id === id)?.displayName ?? "Someone");
  const activeIds = trip.members.filter((m) => m.status === "active").map((m) => m.id);
  const budget = computeBudget(me.id, activeIds, items, expenses);
  const confirmed = settlements.filter((s) => s.confirmedAt);
  const pending = settlements.filter((s) => !s.confirmedAt);
  // Balances shown are from confirmed payments only. Suggestions also count pending
  // payments, so nobody is told to pay something they've already sent.
  const balances = computeBalances(trip.members.map((m) => m.id), expenses, confirmed);
  const payments = settleUpWithPending(balances, pending);
  const myPayments = payments.filter((p) => p.from === me.id);
  const owedToMe = payments.filter((p) => p.to === me.id);
  const mySentPending = pending.filter((p) => p.from === me.id);
  const max = Math.max(1, ...balances.map((b) => Math.abs(b.netCents)));

  return (
    <>
      {!isDemoMode() && <PendingExpenseNotice key={me.id} tripId={trip.id} actorId={me.id} currency={trip.currency} />}
      {/* What I owe, or am owed */}
      {myPayments.length > 0 ? (
        myPayments.map((p) => (
          <SettleCard
            key={p.to}
            tripId={trip.id}
            toId={p.to}
            toName={name(p.to)}
            amountCents={p.amountCents}
            amountLabel={formatMoney(p.amountCents, cur)}
            canRecord={canSettle}
          />
        ))
      ) : mySentPending.length > 0 ? (
        <WaitingCard
          text={mySentPending.map((p) => `${formatMoney(p.amountCents, cur)} to ${name(p.to)}`).join(", ")}
        />
      ) : (
        <section className="rounded-3xl bg-brand p-5 text-white">
          <p className="text-sm font-semibold text-brand-tint">{owedToMe.length ? "You’re owed" : "You’re all square"}</p>
          <p className="font-display text-5xl font-bold tracking-tight">
            {formatMoney(owedToMe.reduce((s, p) => s + p.amountCents, 0), cur)}
          </p>
        </section>
      )}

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

      {/* Everyone's balance */}
      <section aria-labelledby="balances-heading" className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between">
          <h2 id="balances-heading" className="text-xs font-semibold tracking-wider text-muted uppercase">Where everyone stands</h2>
          <span className="flex gap-3 text-xs font-semibold">
            <span className="text-owe">owes</span>
            <span className="text-brand">gets back</span>
          </span>
        </div>
        <ul className="flex flex-col gap-2.5">
          {balances.map((b) => {
            const member = trip.members.find((m) => m.id === b.memberId);
            const pct = `${Math.round((Math.abs(b.netCents) / max) * 100)}%`;
            return (
              <li key={b.memberId} className="flex items-center gap-2.5">
                <Avatar id={b.memberId} name={member?.displayName ?? "?"} size="sm" dimmed={member?.status === "left"} />
                <span className="w-12 truncate text-sm font-semibold">
                  {name(b.memberId)}
                  {member?.status === "left" && <span className="sr-only"> (left)</span>}
                </span>
                <div className="grid h-5 flex-1 grid-cols-2" aria-hidden="true">
                  <div className="flex justify-end border-r-2 border-line">
                    {b.netCents < 0 && <span className="rounded-l-md bg-owe" style={{ width: pct }} />}
                  </div>
                  <div className="flex">{b.netCents > 0 && <span className="rounded-r-md bg-brand" style={{ width: pct }} />}</div>
                </div>
                <span className={`w-20 text-right text-sm font-bold ${b.netCents < 0 ? "text-owe" : b.netCents > 0 ? "text-brand" : "text-muted"}`}>
                  {b.netCents === 0 ? "settled" : `${b.netCents > 0 ? "+" : "−"}${formatMoney(Math.abs(b.netCents), cur)}`}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="text-sm text-muted">
          {payments.length === 0
            ? pending.length
              ? "Everyone will be square once pending payments are confirmed."
              : "Everyone is square."
            : `${payments.length} more ${payments.length === 1 ? "payment settles" : "payments settle"} the whole trip${pending.length ? ", counting pending ones" : ""}.`}
        </p>
      </section>

      {pending.length > 0 && (
        <section aria-labelledby="pending-heading" className="flex flex-col gap-2">
          <h2 id="pending-heading" className="text-xs font-semibold tracking-wider text-muted uppercase">Waiting for confirmation</h2>
          {pending.map((s) => (
            <PendingPayment
              key={s.id}
              settlementId={s.id}
              otherName={name(s.from === me.id ? s.to : s.from)}
              label={`${name(s.from)} paid ${name(s.to)} ${formatMoney(s.amountCents, cur)}`}
              canConfirm={canSettle && s.to === me.id}
              canCancel={canSettle && (s.from === me.id || s.to === me.id)}
            />
          ))}
        </section>
      )}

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

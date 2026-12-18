import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { STATUS_LABEL } from "@/components/ui/StatusBadge";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, listExpenses, listItems, listSettlements } from "@/lib/api/server";
import { computeBalances } from "@/lib/balances";
import { computeBudget, type ItemStatus } from "@/lib/budget";
import { formatMoney } from "@/lib/format";
import { UpcomingItems } from "./UpcomingItems";

const card = "flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5";
const heading = "text-xs font-semibold uppercase tracking-wider text-muted";
const statuses: ItemStatus[] = ["proposed", "planned", "booked"];

export default async function OverviewPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, settlements, me] = await Promise.all([
    getTrip(tripId), listItems(tripId), listExpenses(tripId), listSettlements(tripId), requireCurrentUser(),
  ]);
  if (!trip) notFound();

  const members = trip.members.filter((member) => member.status === "active");
  const budget = computeBudget(me.id, members.map((member) => member.id), items, expenses);
  const balance = computeBalances(trip.members.map(({ id }) => id), expenses,
    settlements.filter((payment) => payment.confirmedAt !== null)).find(({ memberId }) => memberId === me.id);
  const money = (cents: number) => formatMoney(cents, trip.currency);
  const root = "/trips/" + trip.id;
  const forecasts = trip.members.filter((member) => member.status === "active" || budget.estimateByMember.has(member.id));

  return (
    <>
      <section aria-labelledby="overview-budget" className={card}>
        <h2 id="overview-budget" className={heading}>Trip budget</h2>
        <div className="grid grid-cols-2 gap-4">
          <Link href={root + "/plan"} className="rounded-xl">
            <p className="text-sm text-muted">Group forecast</p>
            <p className="break-words font-display text-2xl font-bold">{money(budget.estimatedTotalCents)}</p>
          </Link>
          <Link href={root + "/money#budget-heading"} className="rounded-xl">
            <p className="text-sm text-muted">Your forecast</p>
            <p className="break-words font-display text-2xl font-bold">{money(budget.myEstimateCents)}</p>
          </Link>
        </div>
        <p className="text-sm text-muted">
          Forecasts include recorded costs and planned or booked estimates with no recorded cost. An item with a recorded cost can still have more to pay.
        </p>
        <div className="grid grid-cols-2 gap-4 text-sm">
          <Link href={root + "/money#costs-heading"} className="rounded-xl">
            <p className="text-muted">Group recorded spending</p>
            <p className="font-semibold">{money(budget.spentCents)}</p>
          </Link>
          <Link href={root + "/money#balances-heading"} className="rounded-xl">
            <p className="text-muted">Your recorded shares</p>
            <p className="font-semibold">{money(budget.mySpentShareCents)}</p>
          </Link>
          <Link href={root + "/money#balances-heading"} className="rounded-xl">
            <p className="text-muted">You paid for expenses</p>
            <p className="font-semibold">{money(balance?.paidCents ?? 0)}</p>
          </Link>
          <Link href={root + "/money#settle-up-heading"} className="rounded-xl">
            <p className="text-muted">Your confirmed balance</p>
            <p className="font-semibold">{!balance?.netCents ? "Settled" : balance.netCents < 0
              ? `You owe ${money(-balance.netCents)}` : `You’re owed ${money(balance.netCents)}`}</p>
          </Link>
        </div>
        <Link href={root + "/plan"} className="text-sm font-semibold text-brand">
          Proposed ideas · +{money(budget.proposedCents)} if added
        </Link>
        {budget.unestimatedCount > 0 && <p className="text-sm text-muted">
          {budget.unestimatedCount} planned or booked {budget.unestimatedCount === 1 ? "item has" : "items have"} no estimate yet.
        </p>}
        {budget.unallocatedEstimateCents > 0 && <p className="text-sm text-muted">
          {money(budget.unallocatedEstimateCents)} of the group forecast has no participants to split it between.
        </p>}
      </section>

      <section aria-labelledby="overview-members" className={card}>
        <div className="flex items-center justify-between gap-2">
          <h2 id="overview-members" className={heading}>Members · {members.length}</h2>
          <Link href={root + "/people"} className="text-sm font-semibold text-brand">People</Link>
        </div>
        <p className="text-sm text-muted">Personal forecasts</p>
        <ul className="flex flex-col gap-2">
          {forecasts.map((member) => <li key={member.id}>
            <Link href={root + "/money#budget-heading"} className="flex min-h-10 items-center gap-2 text-sm">
              <Avatar id={member.id} name={member.displayName} size="sm" />
              <span className="min-w-0 flex-1 break-words">{member.displayName}{member.id === me.id ? " (you)" : ""}{member.status === "left" ? " · Left · recorded share" : ""}</span>
              <strong>{money(budget.estimateByMember.get(member.id) ?? 0)}</strong>
            </Link>
          </li>)}
        </ul>
      </section>

      <section aria-labelledby="overview-plan" className={card}>
        <h2 id="overview-plan" className={heading}>Upcoming items</h2>
        <div className="flex flex-wrap gap-2">
          {statuses.map((status) => <Link key={status} href={root + "/plan"}
            className="rounded-full border border-line px-3 py-1 text-sm font-semibold">
            {items.filter((item) => item.status === status).length} {STATUS_LABEL[status]}
          </Link>)}
        </div>
        <UpcomingItems tripPath={root} items={items.map(({ id, title, status, day, startTime }) => ({ id, title, status, day, startTime }))} />
      </section>
    </>
  );
}

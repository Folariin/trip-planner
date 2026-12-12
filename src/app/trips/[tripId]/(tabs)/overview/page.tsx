import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { StatusBadge, STATUS_LABEL } from "@/components/ui/StatusBadge";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, listExpenses, listItems } from "@/lib/api/server";
import { computeBudget, type ItemStatus } from "@/lib/budget";
import { formatDay, formatMoney, formatTime } from "@/lib/format";

const card = "flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5";
const heading = "text-xs font-semibold uppercase tracking-wider text-muted";
const statuses: ItemStatus[] = ["proposed", "planned", "booked"];

export default async function OverviewPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, me] = await Promise.all([
    getTrip(tripId), listItems(tripId), listExpenses(tripId), requireCurrentUser(),
  ]);
  if (!trip) notFound();

  const members = trip.members.filter((member) => member.status === "active");
  const budget = computeBudget(me.id, members.map((member) => member.id), items, expenses);
  const money = (cents: number) => formatMoney(cents, trip.currency);
  const root = "/trips/" + trip.id;
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = items.filter((item) => item.day && item.day >= today)
    .sort((a, b) => a.day!.localeCompare(b.day!) || (a.startTime ?? "24:00").localeCompare(b.startTime ?? "24:00"))
    .slice(0, 3);

  return (
    <>
      <section aria-labelledby="overview-budget" className={card}>
        <h2 id="overview-budget" className={heading}>Trip budget</h2>
        <div className="grid grid-cols-2 gap-4">
          <Link href={root + "/plan"} className="rounded-xl">
            <p className="text-sm text-muted">Group forecast</p>
            <p className="break-words font-display text-2xl font-bold">{money(budget.estimatedTotalCents)}</p>
          </Link>
          <Link href={root + "/money"} className="rounded-xl">
            <p className="text-sm text-muted">Your forecast</p>
            <p className="break-words font-display text-2xl font-bold">{money(budget.myEstimateCents)}</p>
          </Link>
        </div>
        <p className="text-sm text-muted">
          Planned and booked estimates, with recorded costs used where available.
        </p>
        <Link href={root + "/money"} className="text-sm font-semibold text-brand">Recorded spending · {money(budget.spentCents)}</Link>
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
          {members.map((member) => <li key={member.id}>
            <Link href={root + "/money"} className="flex min-h-10 items-center gap-2 text-sm">
              <Avatar id={member.id} name={member.displayName} size="sm" />
              <span className="min-w-0 flex-1 break-words">{member.displayName}{member.id === me.id ? " (you)" : ""}</span>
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
        {upcoming.length ? <ul className="divide-y divide-line-soft">
          {upcoming.map((item) => <li key={item.id}>
            <Link href={root + "/plan?day=" + item.day} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{item.title}</p>
                <p className="text-sm text-muted">{formatDay(item.day!)}{item.startTime ? " · " + formatTime(item.startTime) : ""}</p>
              </div>
              <StatusBadge status={item.status} />
            </Link>
          </li>)}
        </ul> : <p className="text-sm text-muted">No upcoming dated items.</p>}
      </section>
    </>
  );
}

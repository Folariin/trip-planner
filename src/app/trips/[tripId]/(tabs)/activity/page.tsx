import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { getTrip, listActivity } from "@/lib/api/server";
import { activityCursor, activityTime, describeActivity, shareChange, type TripActivityEvent } from "@/lib/tripActivity";
import { formatMoney } from "@/lib/format";

export default async function TripActivityPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ at?: string; before?: string }>;
}) {
  const [{ tripId }, { at, before }] = await Promise.all([params, searchParams]);
  const cursor = activityCursor(at, before);
  const trip = await getTrip(tripId);
  if (!trip) notFound();
  const { events, older, latest } = await listActivity(tripId, cursor ?? undefined);
  const names = new Map(trip.members.map((member) => [member.id, member.displayName]));
  const now = Date.now();
  const href = `/trips/${tripId}/activity`;
  const render = (event: TripActivityEvent) =>
    <ActivityEntry key={event.id} event={event} names={names} now={now} currency={trip.currency} />;

  return (
    <section aria-labelledby="trip-activity" className="grid gap-4">
      <div>
        <h2 id="trip-activity" className="font-display text-2xl font-bold tracking-tight">Activity</h2>
        <p className="text-sm text-muted">Trip history, newest first. Payment entries describe records made in the app.</p>
      </div>
      {cursor && <aside aria-label="Latest activity" className="grid gap-2 rounded-2xl bg-brand-soft p-3">
        <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-brand" href={href}>Back to newest activity</Link>
        {latest && !events.some((event) => event.id === latest.id) && <>
          <h3 className="text-sm font-semibold">Latest activity</h3>
          {render(latest)}
        </>}
      </aside>}
      {events.length ? (
        <ol aria-label="Recorded activity" className="grid gap-2">
          {events.map((event) => <li key={event.id}>{render(event)}</li>)}
        </ol>
      ) : <EmptyState title="No activity to show"><p>Recorded changes will appear here.</p></EmptyState>}
      {older && (
        <Link href={href + "?" + new URLSearchParams({ at: older.at, before: String(older.id) })}
          className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-line bg-surface text-sm font-semibold text-brand">
          Older activity
        </Link>
      )}
    </section>
  );
}

function ActivityEntry({ event, names, now, currency }: {
  event: TripActivityEvent; names: ReadonlyMap<string, string>; now: number; currency: string;
}) {
  const description = describeActivity(event, names);
  const time = activityTime(event.at, now);
  const actor = event.actorId ? names.get(event.actorId) ?? "Former or unavailable member" : "Unknown actor";
  const change = shareChange(event.expenseSplit);
  const departure = event.action === "expense.participant_left" && change?.before.has(change.member);
  const showShares = (event.action === "expense.enrolled" || event.action === "expense.unenrolled") && change?.after;
  const money = (cents: number | undefined) => cents === undefined ? "No share" : formatMoney(cents, currency);
  const name = (id: string) => names.get(id) ?? "Former or unavailable member";

  return (
    <article className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-2xl border border-line bg-surface p-3">
      <span className="flex size-8 items-center justify-center rounded-xl bg-brand-soft text-brand">
        <Icon name={description.icon} size={17} />
      </span>
      <div className="grid min-w-0 gap-1">
        <p className="text-sm font-semibold"><bdi>{actor}</bdi></p>
        <h3 className="text-sm font-medium wrap-anywhere">{description.title}</h3>
        {description.detail && <p className="text-sm text-muted wrap-anywhere"><bdi>{description.detail}</bdi></p>}
        {description.state && <span className="w-fit rounded-full bg-brand-soft px-2 py-1 text-xs font-semibold text-brand-ink">{description.state}</span>}
        {departure && change && <p className="text-sm text-muted">Recorded share at departure: {money(change.before.get(change.member))}.</p>}
        {showShares && change?.after && (
          <details className="text-sm">
            <summary className="min-h-10 cursor-pointer py-2 font-semibold text-brand">Before and after shares</summary>
            <ul className="grid gap-1 pb-1 text-muted">
              {[...new Set([change.payer, ...change.before.keys(), ...change.after.keys()])].map((id) => (
                <li className="wrap-anywhere" key={id}><bdi>{name(id)}</bdi>{id === change.payer && " (payer)"} · {money(change.before.get(id))} → {money(change.after!.get(id))}</li>
              ))}
            </ul>
          </details>
        )}
        <time dateTime={event.at} title={time.absolute} className="text-xs text-muted">
          <span aria-hidden="true">{time.label}</span><span className="sr-only">{time.absolute}</span>
        </time>
      </div>
    </article>
  );
}

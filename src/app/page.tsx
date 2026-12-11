import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { getCurrentUser, listMyTrips, type TripSummary } from "@/lib/api";
import { SAMPLE_INVITE_CODE } from "@/lib/api/sample-data";
import { daysUntil, formatDateRange, formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic"; // the countdown depends on today's date

export default async function HomePage() {
  const [me, trips] = await Promise.all([getCurrentUser(), listMyTrips()]);
  const upcoming = trips
    .filter((t) => t.myStatus === "active" && (!t.endDate || daysUntil(t.endDate) >= 0))
    .sort((a, b) => (a.startDate ?? "9999").localeCompare(b.startDate ?? "9999"));
  const past = trips.filter((t) => !upcoming.includes(t));
  const [next, ...later] = upcoming;

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 pb-8 pt-6">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-muted">Hi {me.displayName}</p>
          <h1 className="font-display text-3xl font-bold tracking-tight">My trips</h1>
        </div>
        <Avatar id={me.id} name={me.displayName} size="lg" />
      </header>

      {next ? <NextTripCard trip={next} /> : (
        <EmptyState title="No trips yet">Start one, or open an invite link a friend sent you.</EmptyState>
      )}

      {later.length > 0 && <TripList title="Also coming up" trips={later} />}
      {past.length > 0 && <TripList title="Past" trips={past} />}

      <div className="mt-auto flex gap-3">
        <Link href="/trips/new" className="flex h-14 flex-1 items-center justify-center rounded-2xl bg-ink text-base font-semibold text-white">
          New trip
        </Link>
        <Link
          href={`/join/${SAMPLE_INVITE_CODE}`}
          className="flex h-14 flex-1 items-center justify-center rounded-2xl border-2 border-line bg-surface text-base font-semibold"
        >
          Try an invite link
        </Link>
      </div>
    </main>
  );
}

function NextTripCard({ trip }: { trip: TripSummary }) {
  const days = trip.startDate ? daysUntil(trip.startDate) : null;
  return (
    <Link href={`/trips/${trip.id}/plan`} className="overflow-hidden rounded-3xl border border-line bg-surface">
      <div className="flex flex-col gap-3 bg-brand p-5 text-white">
        <div className="flex items-center justify-between">
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-brand">Next trip</span>
          <span className="text-sm font-semibold text-brand-tint">{formatDateRange(trip.startDate, trip.endDate)}</span>
        </div>
        {days !== null && days > 0 ? (
          <p className="flex items-baseline gap-2">
            <span className="font-display text-7xl leading-none font-bold tracking-tighter">{days}</span>
            <span className="text-base font-semibold text-brand-tint">{days === 1 ? "day to go" : "days to go"}</span>
          </p>
        ) : (
          <p className="font-display text-3xl font-bold">{days === 0 ? "Starts today" : "Happening now"}</p>
        )}
        <h2 className="font-display text-2xl leading-tight font-bold">{trip.name}</h2>
      </div>
      <div className="mx-4 border-t-2 border-dashed border-line" />
      <dl className="grid grid-cols-3 gap-2 p-4 text-center">
        <Stat label="People" value={String(trip.memberCount)} />
        <Stat label="Where" value={trip.destination?.split(",")[0] ?? "TBD"} />
        <Stat
          label={trip.myNetCents < 0 ? "You owe" : "You’re owed"}
          value={formatMoney(Math.abs(trip.myNetCents), trip.currency)}
          tone={trip.myNetCents < 0 ? "owe" : undefined}
        />
      </dl>
    </Link>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "owe" }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`truncate text-lg font-bold ${tone === "owe" ? "text-owe" : ""}`}>{value}</dd>
    </div>
  );
}

function TripList({ title, trips }: { title: string; trips: TripSummary[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wider text-muted uppercase">{title}</h2>
      {trips.map((t) => (
        <div key={t.id} className="flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3.5">
          <div>
            <p className="font-display text-[17px] font-semibold">{t.name}</p>
            <p className="text-sm text-muted">
              {formatDateRange(t.startDate, t.endDate)} · {t.memberCount} people
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              t.myStatus === "left" ? "bg-line text-ink-soft" : t.myNetCents === 0 ? "bg-brand-soft text-brand-ink" : "bg-owe-soft text-owe"
            }`}
          >
            {t.myStatus === "left" ? "You left" : t.myNetCents === 0 ? "Settled" : "Open balance"}
          </span>
        </div>
      ))}
    </section>
  );
}

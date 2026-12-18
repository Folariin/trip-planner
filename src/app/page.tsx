import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { YouButton } from "@/components/YouButton";
import { isDemoMode, type TripSummary } from "@/lib/api";
import { SAMPLE_INVITE_CODE } from "@/lib/api/sample-data";
import { getCurrentUser, isConnected, listMyTrips } from "@/lib/api/server";
import { formatDateRange, formatMoney, tripTiming } from "@/lib/format";

export const dynamic = "force-dynamic"; // the countdown depends on today's date

export default async function HomePage() {
  // Trips aren't read from Supabase until they're connected (PR D). Until then this page says so,
  // and never shows an empty or sample list in their place.
  const tripsConnected = isConnected("trips");
  const [me, trips] = await Promise.all([getCurrentUser(), tripsConnected ? listMyTrips() : null]);

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 pb-8 pt-6">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-muted">{me ? `Hi ${me.displayName}` : "Hi there"}</p>
          <h1 className="font-display text-3xl font-bold tracking-tight">My trips</h1>
        </div>
        <YouButton me={me} />
      </header>

      {trips ? (
        <Trips trips={trips} />
      ) : (
        <EmptyState title="Trips are on their way">
          Creating and joining trips isn’t connected to the database yet. {me ? "Your name is saved for when it is." : "You can add your name now."}
        </EmptyState>
      )}
    </main>
  );
}

function Trips({ trips }: { trips: TripSummary[] }) {
  const withTiming = trips.map((t) => ({ trip: t, timing: tripTiming(t.startDate, t.endDate) }));
  // Undated trips are still being planned, so they count as upcoming, after the dated ones.
  const upcoming = withTiming
    .filter(({ trip, timing }) => trip.myStatus === "active" && timing.kind !== "past")
    .sort((a, b) => (a.trip.startDate ?? "9999-12-31").localeCompare(b.trip.startDate ?? "9999-12-31"))
    .map(({ trip }) => trip);
  const past = trips.filter((t) => !upcoming.includes(t)).sort((a, b) =>
    (b.endDate ?? b.startDate ?? "").localeCompare(a.endDate ?? a.startDate ?? "") || a.id.localeCompare(b.id));
  const [next, ...later] = upcoming;

  return (
    <>
      {next ? <NextTripCard trip={next} /> : past.length === 0 && (
        <EmptyState title="No trips yet">Start one, or open an invite link a friend sent you.</EmptyState>
      )}

      {later.length > 0 && <TripList title="Also coming up" trips={later} tab="plan" />}
      {past.length > 0 && <TripList title="Past" trips={past} tab="money" />}

      <div className="mt-auto flex gap-3">
        <Link href="/trips/new" className="flex h-14 flex-1 items-center justify-center rounded-2xl bg-ink text-base font-semibold text-white">
          New trip
        </Link>
        {/* The sample invite code only exists in demo mode. */}
        {isDemoMode() && (
          <Link
            href={`/join/${SAMPLE_INVITE_CODE}`}
            className="flex h-14 flex-1 items-center justify-center rounded-2xl border-2 border-line bg-surface text-base font-semibold"
          >
            Try an invite link
          </Link>
        )}
      </div>
    </>
  );
}

function NextTripCard({ trip }: { trip: TripSummary }) {
  const timing = tripTiming(trip.startDate, trip.endDate);
  return (
    <Link href={`/trips/${trip.id}/plan`} className="overflow-hidden rounded-3xl border border-line bg-surface">
      <div className="flex flex-col gap-3 bg-brand p-5 text-white">
        <div className="flex items-center justify-between">
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-brand">Next trip</span>
          <span className="text-sm font-semibold text-brand-tint">{formatDateRange(trip.startDate, trip.endDate)}</span>
        </div>
        {timing.kind === "upcoming" ? (
          <p className="flex items-baseline gap-2">
            <span className="font-display text-7xl leading-none font-bold tracking-tighter">{timing.days}</span>
            <span className="text-base font-semibold text-brand-tint">{timing.days === 1 ? "day to go" : "days to go"}</span>
          </p>
        ) : (
          <p className="font-display text-3xl font-bold">
            {timing.kind === "today" ? "Starts today" : timing.kind === "ongoing" ? "Happening now" : "Pick some dates"}
          </p>
        )}
        <h2 className="font-display text-2xl leading-tight font-bold">{trip.name}</h2>
      </div>
      <div className="mx-4 border-t-2 border-dashed border-line" />
      <dl className="grid grid-cols-3 gap-2 p-4 text-center">
        <Stat label="People" value={String(trip.memberCount)} />
        <Stat label="Where" value={trip.destination?.split(",")[0] ?? "TBD"} />
        <Stat
          label={trip.myNetCents < 0 ? "You owe" : trip.myNetCents > 0 ? "You’re owed" : "Balance"}
          value={trip.myNetCents === 0 ? "Square" : formatMoney(Math.abs(trip.myNetCents), trip.currency)}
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

function TripList({ title, trips, tab }: { title: string; trips: TripSummary[]; tab: "plan" | "money" }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wider text-muted uppercase">{title}</h2>
      {trips.map((t) => (
        <Link
          key={t.id}
          href={`/trips/${t.id}/${t.myStatus === "left" ? "former" : tab}`}
          className="flex items-center justify-between rounded-2xl border border-line bg-surface px-4 py-3.5"
        >
          <div>
            <p className="font-display text-[17px] font-semibold">{t.name}</p>
            <p className="text-sm text-muted">
              {t.myStatus === "left" ? (t.myNetCents
                ? (t.myNetCents < 0 ? "You owe " : "You’re owed ") + formatMoney(Math.abs(t.myNetCents), t.currency)
                : "Balance settled")
                : `${t.startDate ? formatDateRange(t.startDate, t.endDate) : "No dates yet"} · ${t.memberCount} people`}
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              t.myStatus === "left" ? "bg-line text-ink-soft" : t.myNetCents === 0 ? "bg-brand-soft text-brand-ink" : "bg-owe-soft text-owe"
            }`}
          >
            {t.myStatus === "left" ? "You left" : t.myNetCents === 0 ? "Settled" : "Open balance"}
          </span>
        </Link>
      ))}
    </section>
  );
}

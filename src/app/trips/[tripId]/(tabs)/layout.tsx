import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AvatarStack } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { TabBar } from "@/components/TabBar";
import { getFormerTrip, getTrip } from "@/lib/api/server";
import { requireCurrentUser } from "@/lib/api/require";
import { isDemoMode } from "@/lib/config";
import { TripLiveUpdates } from "@/components/TripLiveUpdates";
import { formatDateRange } from "@/lib/format";

export default async function TripTabsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [trip, me] = await Promise.all([getTrip(tripId), requireCurrentUser()]);
  if (!trip && await getFormerTrip(tripId)) redirect(`/trips/${tripId}/former`);
  if (!trip) notFound();
  const active = trip.members.filter((m) => m.status === "active");

  return (
    <TripLiveUpdates key={trip.id + ':' + me.id} tripId={trip.id} expectedUser={me.id} enabled={!isDemoMode()}>
      <header className="bg-brand px-5 pb-5 pt-3 text-white">
        <Link href="/" aria-label="Back to my trips" className="-ml-3 flex size-11 items-center justify-center rounded-full hover:bg-white/10">
          <Icon name="back" size={22} />
        </Link>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight">{trip.name}</h1>
            <p className="mt-1 text-sm text-brand-tint">
              {formatDateRange(trip.startDate, trip.endDate)}
              {trip.destination ? ` · ${trip.destination}` : ""}
            </p>
          </div>
          <AvatarStack people={active.map((m) => ({ id: m.id, name: m.displayName }))} max={4} />
        </div>
      </header>
      <main className="flex flex-1 flex-col gap-4 px-4 pb-28 pt-4">{children}</main>
      <TabBar tripId={trip.id} />
    </TripLiveUpdates>
  );
}

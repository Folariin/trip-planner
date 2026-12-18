import { notFound, redirect } from "next/navigation";
import { TripLiveUpdates } from "@/components/TripLiveUpdates";
import { requireCurrentUser } from "@/lib/api/require";
import { getFormerTrip, getTrip, listExpenses, listItems, listSettlements } from "@/lib/api/server";
import { computeBalances } from "@/lib/balances";
import { hasCatchUpContent } from "@/lib/catchUp";
import { isDemoMode } from "@/lib/config";
import { CatchUpFlow } from "./CatchUpFlow";

export default async function CatchUpPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ joined?: string; remove?: string; member?: string; revision?: string }>;
}) {
  const [{ tripId }, { joined, remove, member, revision }] = await Promise.all([params, searchParams]);
  const [trip, items, expenses, me] = await Promise.all([getTrip(tripId), listItems(tripId), listExpenses(tripId), requireCurrentUser()]);
  const viewer = trip?.members.find((member) => member.id === me.id);
  if (!trip && await getFormerTrip(tripId)) redirect(`/trips/${tripId}/former`);
  if (!trip || !viewer) notFound();
  if (joined === "1" && !hasCatchUpContent(items, expenses)) redirect(`/trips/${tripId}/plan`);

  const settlements = await listSettlements(tripId);
  const balance = computeBalances(trip.members.map((member) => member.id), expenses,
    settlements.filter((payment) => payment.confirmedAt !== null)).find((entry) => entry.memberId === me.id)!;
  return (
    <TripLiveUpdates key={`${tripId}:${me.id}`} tripId={tripId} expectedUser={me.id} enabled={!isDemoMode()}>
      <CatchUpFlow tripId={tripId} tripName={trip.name} currency={trip.currency} viewer={viewer}
        members={trip.members} items={items} expenses={expenses} balance={balance} enabled={!isDemoMode() && viewer.status === "active"} removeId={remove} removeUser={member} removeRevision={revision} />
    </TripLiveUpdates>
  );
}

import { TripLiveUpdates } from "@/components/TripLiveUpdates";
import { isDemoMode } from "@/lib/config";
import { notFound, redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/api/require";
import { getFormerTrip, getTrip, listExpenses, listItems } from "@/lib/api/server";
import { isConnected } from "@/lib/api/status";
import { canManageExpense } from "@/lib/api/expense-request";
import { AddCostForm } from "./AddCostForm";

export default async function AddCostPage({
  params,
  searchParams,
}: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ item?: string; expense?: string }>;
}) {
  const [{ tripId }, { item: itemId, expense: expenseId }] = await Promise.all([params, searchParams]);
  const [trip, items, me, expenses] = await Promise.all([
    getTrip(tripId), listItems(tripId), requireCurrentUser(), expenseId ? listExpenses(tripId) : [],
  ]);
  if (!trip && await getFormerTrip(tripId)) redirect(`/trips/${tripId}/former`);
  if (!trip) notFound();
  const item = itemId ? items.find((i) => i.id === itemId) ?? null : null;
  const expense = expenses.find((entry) => entry.id === expenseId);
  const active = trip.members.filter((m) => m.status === "active");

  const canRetry = !isDemoMode() && isConnected("expenses") && active.some((member) => member.id === me.id);

  return (
    <TripLiveUpdates key={trip.id + ":" + me.id} tripId={trip.id} expectedUser={me.id} enabled={!isDemoMode()}>
    <AddCostForm key={expenseId ?? itemId ?? "standalone"}
      tripId={trip.id}
      currency={trip.currency}
      canRetry={canRetry}
      isOrganizer={active.some((member) => member.id === me.id && member.role === "organizer")}
      canWrite={canRetry && (!expenseId || (!!expense && canManageExpense(trip, me.id, expense)))}
      missingItem={!!itemId && !item}
      expense={expense}
      editing={!!expenseId}
      formerMembers={trip.members.filter((m) => m.status === "left").map((m) => ({ id: m.id, name: m.displayName }))}
      meId={me.id}
      members={active.map((m) => ({ id: m.id, name: m.displayName }))}
      item={item ? { id: item.id, title: item.title, participantIds: item.participantIds, everyoneParticipates: item.everyoneParticipates, estimatedCents: item.estimatedCents } : null}
    />
    </TripLiveUpdates>
  );
}

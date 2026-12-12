import { notFound } from "next/navigation";
import { isDemoMode } from "@/lib/config";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, isConnected, listExpenses, listItems } from "@/lib/api/server";
import { PlanView } from "./PlanView";

export default async function PlanPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, me] = await Promise.all([getTrip(tripId), listItems(tripId), listExpenses(tripId), requireCurrentUser()]);
  if (!trip) notFound();
  return <PlanView trip={trip} items={items} expenses={expenses} meId={me.id}
    canManage={!isDemoMode() && isConnected("itinerary") && trip.members.some((member) => member.id === me.id && member.status === "active")}
    canParticipate={isConnected("participation")} canAddCost={isConnected("expenses")} />;
}

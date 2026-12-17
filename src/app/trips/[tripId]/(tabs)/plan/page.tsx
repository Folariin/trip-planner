import { notFound } from "next/navigation";
import { isDemoMode } from "@/lib/config";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, isConnected, listExpenses, listItems } from "@/lib/api/server";
import { PlanView } from "./PlanView";

export default async function PlanPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ day?: string | string[]; mine?: string | string[] }>;
}) {
  const [{ tripId }, { day, mine }] = await Promise.all([params, searchParams]);
  const [trip, items, expenses, me] = await Promise.all([getTrip(tripId), listItems(tripId), listExpenses(tripId), requireCurrentUser()]);
  if (!trip) notFound();
  const active = !isDemoMode() && trip.members.some((member) => member.id === me.id && member.status === "active");
  return <PlanView initialMineOnly={mine === "1"} initialDay={typeof day === "string" ? day : null} trip={trip} items={items} expenses={expenses} meId={me.id}
    canManage={active && isConnected("itinerary")}
    canParticipate={active && isConnected("participation")} canAddCost={active && isConnected("expenses")} />;
}

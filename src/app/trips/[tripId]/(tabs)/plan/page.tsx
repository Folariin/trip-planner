import { notFound } from "next/navigation";
import { getCurrentUser, getTrip, listExpenses, listItems } from "@/lib/api/server";
import { PlanView } from "./PlanView";

export default async function PlanPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, me] = await Promise.all([getTrip(tripId), listItems(tripId), listExpenses(tripId), getCurrentUser()]);
  if (!trip) notFound();
  return <PlanView trip={trip} items={items} expenses={expenses} meId={me.id} />;
}

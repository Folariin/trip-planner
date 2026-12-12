import { notFound } from "next/navigation";
import { getCurrentUser, getTrip, listItems } from "@/lib/api/server";
import { AddCostForm } from "./AddCostForm";

export default async function AddCostPage({
  params,
  searchParams,
}: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ item?: string }>;
}) {
  const [{ tripId }, { item: itemId }] = await Promise.all([params, searchParams]);
  const [trip, items, me] = await Promise.all([getTrip(tripId), listItems(tripId), getCurrentUser()]);
  if (!trip) notFound();
  const item = itemId ? items.find((i) => i.id === itemId) ?? null : null;
  const active = trip.members.filter((m) => m.status === "active");

  return (
    <AddCostForm
      tripId={trip.id}
      currency={trip.currency}
      meId={me.id}
      members={active.map((m) => ({ id: m.id, name: m.displayName }))}
      item={item ? { id: item.id, title: item.title, participantIds: item.participantIds, estimatedCents: item.estimatedCents } : null}
    />
  );
}

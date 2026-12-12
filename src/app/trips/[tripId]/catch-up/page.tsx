import { notFound } from "next/navigation";
import { isDemoMode } from "@/lib/api";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, listExpenses, listItems } from "@/lib/api/server";
import { planCatchUp } from "@/lib/catchUp";
import { CatchUpFlow, type CatchUpCost } from "./CatchUpFlow";

export default async function CatchUpPage({ params }: { params: Promise<{ tripId: string }> }) {
  if (!isDemoMode()) notFound();
  const { tripId } = await params;
  const [trip, items, expenses, me] = await Promise.all([getTrip(tripId), listItems(tripId), listExpenses(tripId), requireCurrentUser()]);
  if (!trip) notFound();

  const name = (id: string) => trip.members.find((m) => m.id === id)?.displayName ?? "the payer";
  const counts = {
    booked: items.filter((i) => i.status === "booked").length,
    planned: items.filter((i) => i.status === "planned").length,
    proposed: items.filter((i) => i.status === "proposed").length,
  };

  // All share maths comes from planCatchUp(), which uses the same splitting engine as everything else.
  const entries = planCatchUp(expenses, me.id);
  const costs: CatchUpCost[] = expenses.map((e, i) => {
    const item = e.itemId ? items.find((it) => it.id === e.itemId) : undefined;
    return {
      title: e.title,
      type: item?.type ?? "other",
      when: item?.day ?? null,
      payerName: name(e.paidBy),
      amountCents: e.amountCents,
      entry: entries[i],
    };
  });

  return <CatchUpFlow tripId={trip.id} myName={me.displayName} currency={trip.currency} counts={counts} costs={costs} />;
}

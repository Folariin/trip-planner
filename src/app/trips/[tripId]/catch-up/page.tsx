import { notFound } from "next/navigation";
import { getCurrentUser, getTrip, listExpenses, listItems } from "@/lib/api";
import { CatchUpFlow, type CatchUpCost } from "./CatchUpFlow";

export default async function CatchUpPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, items, expenses, me] = await Promise.all([getTrip(tripId), listItems(tripId), listExpenses(tripId), getCurrentUser()]);
  if (!trip) notFound();

  const name = (id: string) => trip.members.find((m) => m.id === id)?.displayName ?? "someone";
  const counts = {
    booked: items.filter((i) => i.status === "booked").length,
    planned: items.filter((i) => i.status === "planned").length,
    proposed: items.filter((i) => i.status === "proposed").length,
  };

  const costs: CatchUpCost[] = expenses.map((e) => {
    const item = e.itemId ? items.find((i) => i.id === e.itemId) : undefined;
    const already = e.shares.some((s) => s.memberId === me.id);
    const othersNow = e.shares.filter((s) => s.memberId !== me.id).length;
    return {
      id: e.id,
      title: e.title,
      type: item?.type ?? "other",
      when: item?.day ?? null,
      payerName: name(e.paidBy),
      amountCents: e.amountCents,
      splitType: e.splitType,
      alreadyIn: already,
      // What everyone pays now, and what they'd pay with me in
      shareNowCents: Math.floor(e.amountCents / Math.max(1, othersNow)),
      shareWithMeCents: Math.floor(e.amountCents / (othersNow + 1)),
    };
  });

  return <CatchUpFlow tripId={trip.id} myName={me.displayName} currency={trip.currency} counts={counts} costs={costs} />;
}

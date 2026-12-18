import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/api/require";
import { getFormerPaymentNames, getFormerTrip, getTrip, listSettlements } from "@/lib/api/server";
import { TripLiveUpdates } from "@/components/TripLiveUpdates";
import { formatMoney } from "@/lib/format";
import { MembershipActions } from "../(tabs)/people/MembershipActions";
import { SettleActions } from "../(tabs)/money/SettleActions";

export default async function FormerTripPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ before?: string }>;
}) {
  const [{ tripId }, { before }, me] = await Promise.all([params, searchParams, requireCurrentUser()]);
  const trip = await getFormerTrip(tripId, before);
  if (!trip) {
    if (await getTrip(tripId)) redirect(`/trips/${tripId}/plan`);
    notFound();
  }
  const [settlements, names] = await Promise.all([listSettlements(tripId), getFormerPaymentNames(tripId)]);
  const history = settlements.filter((payment) => payment.from === me.id || payment.to === me.id);
  names[me.id] = me.displayName;
  if (trip.offer) names[trip.offer.to] = trip.offer.name;
  const money = (cents: number) => formatMoney(cents, trip.currency);
  const page = trip.costs.slice(0, 20);
  return (
    <TripLiveUpdates key={tripId + ":left:" + me.id} tripId={tripId} expectedUser={me.id} expectedStatus="left" enabled>
      <main className="flex flex-1 flex-col gap-4 p-4">
        <Link href="/" className="min-h-11 font-semibold text-brand">Back to my trips</Link>
        <header className="grid gap-1">
          <h1 className="font-display text-2xl font-bold">{trip.name}</h1>
          <p className="text-sm text-muted">You’ve left this trip. This page shows your financial obligations and payments.</p>
          {trip.departedAt && <time className="text-sm text-muted" dateTime={trip.departedAt}>Left on {trip.departedAt.slice(0, 10)}</time>}
          <p className="text-sm text-muted">You can rejoin with a current invitation.</p>
        </header>
        <section aria-label="Your recorded balance" className="grid gap-2 rounded-2xl border border-line bg-surface p-4">
          <h2 className="font-semibold">{trip.netCents === 0 ? "Your balance is settled"
            : (trip.netCents < 0 ? "You owe " : "You’re owed ") + money(Math.abs(trip.netCents))}</h2>
          <p className="text-sm">Paid for expenses {money(trip.paidCents)} · Recorded shares {money(trip.shareCents)}</p>
          <p className="text-sm text-muted">Only confirmed payments change this balance.</p>
        </section>
        <section aria-label="Your costs" className="grid gap-2 rounded-2xl border border-line bg-surface p-4">
          <h2 className="font-semibold">Your recorded costs</h2>
          {page.length ? <ul className="divide-y divide-line">
            {page.map((cost) => <li key={cost.id} className="grid gap-1 py-2">
              <p className="break-words font-semibold">{cost.title}</p>
              <p className="text-sm">Paid by {cost.payerName}</p>
              {cost.paidCents !== null && <p className="text-sm">You paid {money(cost.paidCents)}</p>}
              {cost.shareCents !== null && <p className="text-sm">Your share {money(cost.shareCents)}</p>}
            </li>)}
          </ul> : <p className="text-sm text-muted">No recorded costs on this page.</p>}
          {trip.costs.length > page.length && <Link className="font-semibold text-brand" href={`?before=${page.at(-1)!.id}`}>Older costs</Link>}
        </section>
        {trip.changes.length > 0 && <section aria-label="Changes to your costs" className="grid gap-2 rounded-2xl border border-line bg-surface p-4">
          <h2 className="font-semibold">Recent changes to your costs</h2>
          <ul className="divide-y divide-line">
            {trip.changes.map((change) => <li key={change.id} className="grid gap-1 py-2 text-sm">
              <p className="break-words font-semibold">{change.removed ? "Removed" : "Corrected"} · {change.title}</p>
              <p>Previous payer {change.payerName}</p>
              {change.paidCents !== null && <p>You previously paid {money(change.paidCents)}</p>}
              {change.shareCents !== null && <p>Your previous share {money(change.shareCents)}</p>}
            </li>)}
          </ul>
        </section>}
        <MembershipActions tripId={tripId} viewer={{
          id: me.id, displayName: me.displayName, role: "member", status: "left", joinedAt: "", revision: trip.membershipRevision,
        }} members={[]} commitments={{ paid: money(trip.paidCents), shares: money(trip.shareCents),
          balance: money(Math.abs(trip.netCents)), pending: history.filter((payment) => !payment.confirmedAt && !payment.cancelledAt).length }} />
        <SettleActions tripId={tripId} actorId={me.id} enabled currency={trip.currency}
          names={names} credits={{}} scopedOffer
          payments={trip.offer ? [{ ...trip.offer, from: me.id }] : []}
          history={history} settled={trip.netCents === 0} emptyLedger={false} />
      </main>
    </TripLiveUpdates>
  );
}

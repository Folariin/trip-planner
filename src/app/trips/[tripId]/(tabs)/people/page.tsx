import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { requireCurrentUser } from "@/lib/api/require";
import { computeBalances } from "@/lib/balances";
import { formatMoney } from "@/lib/format";
import { isDemoMode } from "@/lib/config";
import { getInvite, getTrip, isConnected, listExpenses, listSettlements } from "@/lib/api/server";
import { InviteCard, LinkEmail } from "./PeopleActions";

import { TripEditor } from "./TripEditor";
import { MembershipActions } from "./MembershipActions";

export default async function PeoplePage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, me, invite] = await Promise.all([
    getTrip(tripId), requireCurrentUser(), isConnected("invitations") ? getInvite(tripId) : null,
  ]);
  if (!trip) notFound();

  const viewer = trip.members.find((m) => m.id === me.id);
  const organizers = trip.members.filter((m) => m.role === "organizer" && m.status === "active");
  const active = trip.members.filter((m) => m.status === "active");
  const left = trip.members.filter((m) => m.status === "left");

  const management = !isDemoMode() && isConnected("leaving") && viewer;
  let commitments;
  if (management) {
    const [expenses, settlements] = await Promise.all([listExpenses(tripId), listSettlements(tripId)]);
    const balance = computeBalances(trip.members.map((member) => member.id), expenses,
      settlements.filter((payment) => payment.confirmedAt !== null)).find((row) => row.memberId === me.id)!;
    const money = (cents: number) => formatMoney(cents, trip.currency);
    commitments = {
      paid: money(balance.paidCents), shares: money(balance.shareCents),
      balance: balance.netCents === 0 ? "Your balance is settled" :
        `${balance.netCents < 0 ? "You owe" : "You’re owed"} ${money(Math.abs(balance.netCents))}`,
      pending: settlements.filter((payment) => payment.confirmedAt === null && !payment.cancelledAt
        && (payment.from === me.id || payment.to === me.id)).length,
    };
  }
  return (
    <>
      {!isDemoMode() && viewer && <TripEditor key={`${trip.id}:${me.id}`} trip={trip} actorId={me.id} active={viewer.status === "active"} />}
      {invite && (
        <InviteCard
          tripId={trip.id}
          key={`${trip.id}:${me.id}`}
          actorId={me.id}
          invite={invite}
          isOrganizer={viewer?.status === "active" && viewer.role === "organizer"}
          canManage={!isDemoMode() && isConnected("inviteManagement")}
          organizerName={organizers[0]?.displayName ?? "the organizer"}
        />
      )}

      <section aria-labelledby="members-heading" className="flex flex-col gap-2">
        <h2 id="members-heading" className="text-xs font-semibold tracking-wider text-muted uppercase">
          In this trip ({active.length})
        </h2>
        <ul className="divide-y divide-line-soft rounded-2xl border border-line bg-surface px-4">
          {active.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-3">
              <Avatar id={m.id} name={m.displayName} />
              <span className="flex-1 font-semibold">
                {m.displayName}
                {m.id === me.id && <span className="font-normal text-muted"> (you)</span>}
              </span>
              {m.role === "organizer" && (
                <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-ink">Organizer</span>
              )}
            </li>
          ))}
        </ul>
        {left.length > 0 && (
          <section aria-label="Former members" className="grid gap-2">
            <h3 className="text-sm font-semibold">Former members</h3>
            <ul className="rounded-xl border border-line bg-surface px-4">
              {left.map((member) => <li key={member.id} className="flex items-center gap-3 py-2">
                <Avatar id={member.id} name={member.displayName} size="sm" dimmed />
                <span className="flex-1">{member.displayName}{member.id === me.id && " (you)"}</span>
                <span className="text-xs font-semibold text-muted">Left trip</span>
              </li>)}
            </ul>
            <p className="text-sm text-muted">Their recorded costs and payments still count.</p>
          </section>
        )}
      </section>

      {isConnected("emailLinking") && !me.hasEmail && <LinkEmail />}

      {management && commitments && <MembershipActions key={`${trip.id}:${management.id}`} tripId={trip.id} viewer={management} members={trip.members} commitments={commitments} />}
    </>
  );
}

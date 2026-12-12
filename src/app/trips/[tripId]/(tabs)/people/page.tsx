import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { requireCurrentUser } from "@/lib/api/require";
import { getTrip, isConnected } from "@/lib/api/server";
import { InviteCard, LeaveTrip, LinkEmail } from "./PeopleActions";

export default async function PeoplePage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const [trip, me] = await Promise.all([getTrip(tripId), requireCurrentUser()]);
  if (!trip) notFound();

  const myRole = trip.members.find((m) => m.id === me.id)?.role;
  const organizers = trip.members.filter((m) => m.role === "organizer" && m.status === "active");
  const active = trip.members.filter((m) => m.status === "active");
  const left = trip.members.filter((m) => m.status === "left");

  return (
    <>
      {isConnected("invitations") && trip.inviteCode ? (
        <InviteCard
          tripId={trip.id}
          inviteCode={trip.inviteCode}
          isOrganizer={myRole === "organizer"}
          canManage={isConnected("inviteManagement")}
          organizerName={organizers[0]?.displayName ?? "the organizer"}
        />
      ) : (
        <p className="rounded-2xl border border-line bg-surface p-4 text-sm text-muted">
          Trip invitations are coming soon.
        </p>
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
          <p className="text-sm text-muted">Left the trip: {left.map((m) => m.displayName).join(", ")}. Their costs still count.</p>
        )}
      </section>

      {isConnected("emailLinking") && !me.hasEmail && <LinkEmail />}

      {isConnected("leaving") && <LeaveTrip tripId={trip.id} isOnlyOrganizer={myRole === "organizer" && organizers.length === 1} />}
    </>
  );
}

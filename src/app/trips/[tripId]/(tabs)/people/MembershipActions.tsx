"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@/components/useMutation";
import { writeTripMembership } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import type { Member, MemberRole } from "@/lib/api/types";
import { restoreMembership, type MembershipRequest } from "@/lib/tripMembership";

const changed = "membership-request-changed";
const empty = () => "";
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  return () => window.removeEventListener(changed, listener);
}

type Intent = { member: Member; role?: MemberRole };

export function MembershipActions({ tripId, viewer, members, commitments }: {
  tripId: string;
  viewer: Member;
  members: Member[];
  commitments: { paid: string; shares: string; balance: string; pending: number };
}) {
  const key = `membership-request:${tripId}:${viewer.id}`;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, empty);
  const pending = restoreMembership(raw, tripId, viewer.id);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [error, setError] = useState("");
  const { run, busy } = useMutation();
  const router = useRouter();
  const active = members.filter((member) => member.status === "active");
  const organizers = active.filter((member) => member.role === "organizer");
  const mayManage = viewer.status === "active" && viewer.role === "organizer";
  const onlyOrganizer = mayManage && organizers.length === 1;
  const current = active.find((member) => member.id === intent?.member.id);
  const validIntent = !!intent && !!current && current.revision === intent.member.revision
    && viewer.status === "active" && (intent.role ? mayManage : current.id === viewer.id)
    && !(onlyOrganizer && current.role === "organizer");

  function store(request: MembershipRequest | null) {
    if (request) sessionStorage.setItem(key, JSON.stringify(request));
    else sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(changed));
  }

  async function submit(request: MembershipRequest, retry = false) {
    if (pending && !retry) return;
    setError("");
    const saved = await run(async () => {
      try { store(request); } catch {
        const message = "This browser could not save the membership request for recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      const result = await writeTripMembership(request);
      if (result.ok || !retry) store(null);
      if (!result.ok) {
        setError(result.error.message);
        router.refresh();
      }
      return result;
    }, () => onSuccess.writeTripMembership(!!request.role));
    if (saved) setIntent(null);
  }

  function confirm() {
    if (!intent || !validIntent || intent.member.revision === undefined || pending) return;
    const identity = { tripId, actorId: viewer.id, requestId: crypto.randomUUID(), revision: intent.member.revision };
    void submit(intent.role ? { ...identity, targetUser: intent.member.id, role: intent.role } : identity);
  }

  return (
    <section aria-labelledby="membership-heading" className="grid gap-3 rounded-2xl border border-line bg-surface p-4">
      <h2 id="membership-heading" className="font-bold">Trip membership</h2>
      {error && <p role="alert" className="text-sm text-owe">{error}</p>}
      {pending && <div className="grid gap-2 rounded-xl border border-brand p-3">
        <p className="font-semibold">Unresolved {pending.role ? "organizer role change" : "trip departure"}</p>
        <p className="text-sm">Check the People list. A retry sends the original request.</p>
        <button type="button" disabled={busy} className="min-h-11 font-semibold text-brand" onClick={() => void submit(pending, true)}>Retry membership request</button>
        <button type="button" disabled={busy} className="min-h-11" onClick={() => {
          if (window.confirm("Dismiss recovery? A membership change already made will remain.")) { store(null); setIntent(null); }
        }}>Dismiss recovery</button>
      </div>}

      {viewer.status === "left" ? (
        <div className="grid gap-2 text-sm">
          <p>You can still settle your recorded balance.</p>
          <p>Use a current invitation link with this profile to rejoin.</p>
          <Link href={`/trips/${tripId}/former#settlement-history-heading`} className="inline-flex min-h-11 items-center font-semibold text-brand">View payment history</Link>
        </div>
      ) : (
        <>
          {mayManage && <div className="grid gap-2">
            <h3 className="text-sm font-semibold">Organizer roles</h3>
            <p className="text-sm text-muted">A trip can have several organizers. Promote someone before stepping down or leaving as the last organizer.</p>
            <ul className="grid gap-1">
              {active.map((member) => <li key={member.id}>
                <button type="button" disabled={busy || !!pending || (member.role === "organizer" && onlyOrganizer)}
                  className="min-h-11 text-left text-sm font-semibold text-brand disabled:text-muted"
                  onClick={() => setIntent({ member, role: member.role === "organizer" ? "member" : "organizer" })}>
                  {member.role === "organizer" ? member.id === viewer.id ? "Step down as organizer" : `Remove organizer role from ${member.displayName}`
                    : `Make ${member.displayName} an organizer`}
                </button>
              </li>)}
            </ul>
          </div>}
          {onlyOrganizer ? <p className="text-sm text-muted">You’re the only organizer. Promote another member before leaving.</p>
            : <button type="button" className="min-h-11 text-left text-sm font-semibold text-owe" disabled={busy || !!pending}
              onClick={() => setIntent({ member: viewer })}>Leave this trip</button>}
        </>
      )}

      {intent && !pending && (
        <section aria-label={intent.role ? "Confirm organizer role" : "Confirm departure"} className="grid gap-3 rounded-xl bg-brand-soft p-3">
          {intent.role ? <p className="font-semibold">{intent.role === "organizer"
            ? `Make ${intent.member.displayName} an organizer?`
            : intent.member.id === viewer.id ? "Step down as organizer?" : `Remove the organizer role from ${intent.member.displayName}?`}</p> : <>
            <p className="font-semibold">Leave this trip?</p>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div><dt>Paid for expenses</dt><dd className="font-semibold">{commitments.paid}</dd></div>
              <div><dt>Recorded expense shares</dt><dd className="font-semibold">{commitments.shares}</dd></div>
            </dl>
            <p className="text-sm">{commitments.balance} after confirmed payments.</p>
            {commitments.pending > 0 && <p className="text-sm">Pending payments involving you: {commitments.pending}.</p>}
            <p className="text-sm">Your recorded shares and payments stay as they are. You’ll be removed from activities, and payers of expenses you share can see an in-app notice.</p>
          </>}
          {!validIntent && <p role="alert" className="text-sm text-owe">The People list changed. Close this confirmation and review the latest roles.</p>}
          <button type="button" disabled={busy || !validIntent} onClick={confirm}
            className="min-h-11 rounded-xl bg-ink font-semibold text-white disabled:opacity-60">{intent.role ? "Confirm role change" : "Confirm leaving"}</button>
          <button type="button" disabled={busy} className="min-h-11" onClick={() => setIntent(null)}>Keep membership as is</button>
        </section>
      )}
      {busy && <p role="status" className="text-sm text-muted">Saving membership…</p>}
    </section>
  );
}

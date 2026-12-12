"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { useMutation } from "@/components/useMutation";
import { leaveTrip, linkEmail, resetInviteCode } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";

export function InviteCard({
  tripId,
  inviteCode,
  isOrganizer,
  canManage,
  organizerName,
}: {
  tripId: string;
  inviteCode: string;
  isOrganizer: boolean;
  canManage: boolean;
  organizerName: string;
}) {
  const { show } = useToast();
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  const { run, busy } = useMutation();

  async function copy() {
    const url = `${window.location.origin}/join/${inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopyFallback(null);
      show("Invite link copied. Paste it in your group chat.", "success");
    } catch {
      setCopyFallback(url);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-brand p-5 text-white">
      <h2 className="font-display text-xl font-bold">Invite friends</h2>
      <p className="text-sm text-brand-tint">Anyone with this link can see the trip name, destination, dates, and active members’ display names, and can join. Share it only with people you want to invite.</p>
      <button type="button" onClick={copy} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white font-semibold text-brand">
        <Icon name="link" size={18} /> Copy invite link
      </button>
      {copyFallback && (
        <label className="flex flex-col gap-1 text-xs text-brand-tint">
          Select and copy this link
          <input readOnly value={copyFallback} onFocus={(event) => event.currentTarget.select()}
            className="rounded-xl bg-surface px-3 py-2 text-sm text-ink" />
        </label>
      )}
      {canManage && (isOrganizer ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => resetInviteCode(tripId), onSuccess.resetInviteCode)}
          className="h-11 rounded-2xl border border-white/40 text-sm font-semibold disabled:opacity-60"
        >
          Reset link (old one stops working)
        </button>
      ) : (
        <p className="text-xs text-brand-tint">If the link gets shared too widely, ask {organizerName} to reset it.</p>
      ))}
    </section>
  );
}

export function LinkEmail() {
  const { run, busy } = useMutation();
  const [email, setEmail] = useState("");
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (valid) await run(() => linkEmail(email), onSuccess.linkEmail);
      }}
      className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4"
    >
      <label htmlFor="link-email" className="font-semibold">Keep your trips if you switch phones</label>
      <p className="text-sm text-muted">You joined without an account. Add an email so you can sign back in.</p>
      <div className="flex gap-2">
        <input
          id="link-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="h-11 min-w-0 flex-1 rounded-xl border-2 border-line px-3 outline-none focus:border-brand"
        />
        <button type="submit" disabled={!valid || busy} className="h-11 rounded-xl bg-ink px-4 font-semibold text-white disabled:opacity-40">
          Add
        </button>
      </div>
    </form>
  );
}

export function LeaveTrip({ tripId, isOnlyOrganizer }: { tripId: string; isOnlyOrganizer: boolean }) {
  const { run, busy } = useMutation();
  const [confirming, setConfirming] = useState(false);

  if (isOnlyOrganizer) {
    return <p className="text-center text-sm text-muted">To leave, first make someone else an organizer.</p>;
  }

  return confirming ? (
    <div className="flex flex-col gap-3 rounded-2xl border border-owe/30 bg-owe-soft p-4">
      <p className="text-sm">
        You’ll stop seeing plan changes, but what you paid and owe stays, so you can still settle up. Payers of costs
        you’re in will be told.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (await run(() => leaveTrip(tripId), onSuccess.leaveTrip)) setConfirming(false);
          }}
          className="h-11 flex-1 rounded-xl bg-owe font-semibold text-white disabled:opacity-60"
        >
          Leave trip
        </button>
        <button type="button" onClick={() => setConfirming(false)} className="h-11 flex-1 rounded-xl border border-line bg-surface font-semibold">
          Stay
        </button>
      </div>
    </div>
  ) : (
    <button type="button" onClick={() => setConfirming(true)} className="h-11 text-sm font-semibold text-owe">
      Leave this trip
    </button>
  );
}

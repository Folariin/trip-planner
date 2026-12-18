"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { useMutation } from "@/components/useMutation";
import { linkEmail, resetInviteCode } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { restoreInviteRotation, type InviteRotation } from "@/lib/api/invite-request";

const changed = "invite-rotation-request-changed";
const empty = () => "";
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  return () => window.removeEventListener(changed, listener);
}

export function InviteCard({
  tripId, actorId, invite, isOrganizer, canManage, organizerName,
}: {
  tripId: string;
  actorId: string;
  invite: { code: string; revision: number };
  isOrganizer: boolean;
  canManage: boolean;
  organizerName: string;
}) {
  const { show } = useToast();
  const router = useRouter();
  const [showLink, setShowLink] = useState(false);
  const [confirmRevision, setConfirmRevision] = useState<number | null>(null);
  const [minimumRevision, setMinimumRevision] = useState(0);
  const [error, setError] = useState("");
  const { run, busy } = useMutation();
  const key = `invite-rotation:${tripId}:${actorId}`;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, empty);
  const pending = restoreInviteRotation(raw, tripId, actorId);
  const staleConfirmation = confirmRevision !== null && confirmRevision !== invite.revision;
  const awaitingLink = invite.revision < minimumRevision;
  const control = "min-h-11 rounded-2xl border border-white/40 px-3 text-sm font-semibold disabled:opacity-60";

  function store(request: InviteRotation | null) {
    if (request) sessionStorage.setItem(key, JSON.stringify(request));
    else sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(changed));
  }

  async function copy() {
    const url = `${window.location.origin}/join/${invite.code}`;
    try {
      await navigator.clipboard.writeText(url);
      show("Invite link copied. Paste it in your group chat.", "success");
    } catch {
      setShowLink(true);
    }
  }

  async function rotate(request: InviteRotation, retry = false) {
    if (!canManage || !isOrganizer) return;
    setError("");
    await run(async () => {
      try { store(request); } catch {
        const message = "This browser cannot store the reset request for recovery.";
        setError(message);
        return { ok: false as const, error: { code: "unavailable" as const, message } };
      }
      setConfirmRevision(null);
      const result = await resetInviteCode(request);
      if (result.ok) {
        setMinimumRevision(result.data);
        setShowLink(true);
      } else {
        setError(result.error.message);
        if (result.error.code === "conflict") setMinimumRevision(request.revision + 1);
        router.refresh();
      }
      if (result.ok || !retry || result.error.code === "conflict") store(null);
      return result;
    }, onSuccess.resetInviteCode);
  }

  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-brand p-5 text-white">
      <h2 className="font-display text-xl font-bold">Invite friends</h2>
      <p className="text-sm text-brand-tint">Anyone with this link can see the trip name, destination, dates, and active members’ display names, and can join. Share it only with people you want to invite.</p>
      {error && <p role="alert" className="text-sm">{error}</p>}
      <button type="button" onClick={copy} disabled={!!pending || awaitingLink || busy}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white font-semibold text-brand disabled:opacity-60">
        <Icon name="link" size={18} /> Copy invite link
      </button>
      {awaitingLink && <p role="status" className="text-sm">Loading the current invite link…</p>}
      {showLink && !pending && !awaitingLink && (
        <label className="flex flex-col gap-1 text-xs text-brand-tint">
          Current invite link
          <input readOnly value={`${window.location.origin}/join/${invite.code}`} onFocus={(event) => event.currentTarget.select()}
            className="rounded-xl bg-surface px-3 py-2 text-sm text-ink" />
        </label>
      )}

      {pending ? (
        <div className="grid gap-2 border-t border-white/40 pt-3 text-sm">
          <p className="font-semibold">Unresolved invite reset</p>
          <p>The link may have changed. Retrying checks the original request.</p>
          {isOrganizer && <button type="button" className={control} disabled={busy} onClick={() => void rotate(pending, true)}>Retry invite reset</button>}
          <button type="button" className={control} disabled={busy} onClick={() => {
            if (window.confirm("Dismiss recovery? Any reset already made will remain.")) {
              store(null);
              router.refresh();
            }
          }}>Dismiss recovery</button>
        </div>
      ) : canManage && (isOrganizer ? (
        confirmRevision === null ? (
          <button type="button" className={control} disabled={busy || awaitingLink} onClick={() => {
            setError("");
            setConfirmRevision(invite.revision);
          }}>Reset invite link</button>
        ) : (
          <div role="group" aria-label="Confirm invite reset" className="grid gap-2 border-t border-white/40 pt-3 text-sm">
            <p>{staleConfirmation ? "The invitation changed. Review the current link before starting a new reset."
              : "The previous link will stop working. Everyone who already joined keeps their membership."}</p>
            {!staleConfirmation && <button type="button" className={control} disabled={busy} onClick={() => void rotate({
              tripId, actorId, requestId: crypto.randomUUID(), revision: confirmRevision,
            })}>Confirm reset</button>}
            <button type="button" className={control} disabled={busy} onClick={() => setConfirmRevision(null)}>Cancel reset</button>
          </div>
        )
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

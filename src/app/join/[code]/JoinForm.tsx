"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useMutation } from "@/components/useMutation";
import { joinTrip, type CurrentUser } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { forgetDeletedBrowserSession } from "@/lib/auth/browser";
import { DISPLAY_NAME_INPUT_MAX, checkDisplayName } from "@/lib/displayName";

export function JoinForm({ code, currentProfile, returning, returningRevision, demoTripId }: {
  code: string;
  currentProfile: CurrentUser | null;
  returning: boolean;
  returningRevision?: number;
  demoTripId?: string;
}) {
  const { run, busy: saving } = useMutation();
  const router = useRouter();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [requireName, setRequireName] = useState(false);
  const needsName = requireName || !currentProfile;
  const [recovery, setRecovery] = useState<"session_lost" | "account_deleted" | null>(null);
  const [forgetting, setForgetting] = useState(false);
  const [forgetError, setForgetError] = useState(false);
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  const owner = useRef<string | undefined>(undefined);
  const storageKey = "trip-planner:join:" + code;
  type Attempt = { requestId: string; name?: string; revision?: number };
  const inMemoryAttempt = useRef<Attempt | null>(null);
  function readAttempt() {
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey + ":request") ?? "null");
      const attempt = inMemoryAttempt.current ?? (typeof value?.requestId === "string" ? value as Attempt : null);
      return attempt?.revision === returningRevision ? attempt : null;
    } catch { return inMemoryAttempt.current?.revision === returningRevision ? inMemoryAttempt.current : null; }
  }
  function saveAttempt(attempt: Attempt | null) {
    inMemoryAttempt.current = attempt;
    try {
      if (attempt) sessionStorage.setItem(storageKey + ":request", JSON.stringify(attempt));
      else sessionStorage.removeItem(storageKey + ":request");
    } catch { /* The open form still keeps the attempt. */ }
  }
  const check = checkDisplayName(name);
  const fieldError = check.ok ? null : check.message;

  function saveOwner(userId?: string) {
    owner.current = userId;
    try {
      if (userId) sessionStorage.setItem(storageKey, userId);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // A retry in this open form still uses the original session.
    }
  }

  function restoreOwner() {
    try {
      return owner.current ?? sessionStorage.getItem(storageKey) ?? undefined;
    } catch {
      return owner.current;
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (confirmingRestart) return;
    setTried(true);
    const previous = readAttempt();
    if (!previous && needsName && !check.ok) return;
    const attempt = previous ?? { requestId: crypto.randomUUID(), revision: returningRevision, name: needsName && check.ok ? check.name : undefined };
    await run(async () => {
      const expectedUser = demoTripId ? undefined : restoreOwner() ?? currentProfile?.id;
      const result = await joinTrip(code, attempt.name, { expectedUser, requestId: attempt.requestId, onAttempt: (user) => {
        saveOwner(user);
        saveAttempt(attempt);
      } });
      if (result.ok) {
        saveOwner();
        saveAttempt(null);
      }
      else if (result.error.code === "recovery_session_required") setRecovery("session_lost");
      else if (result.error.code === "recovery_account_deleted") setRecovery("account_deleted");
      else if (result.error.code === "profile_required") { saveAttempt(null); setRequireName(true); }
      return result;
    }, onSuccess.joinTrip);
  }

  async function restart() {
    setForgetError(false);
    const userId = restoreOwner();
    if (recovery === "account_deleted" && userId) {
      setForgetting(true);
      try {
        if (!await forgetDeletedBrowserSession(userId)) {
          setForgetError(true);
          return;
        }
      } catch {
        setForgetError(true);
        return;
      } finally {
        setForgetting(false);
      }
    }
    saveOwner();
    saveAttempt(null);
    setConfirmingRestart(false);
    setRecovery(null);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 p-5 pt-4">
      {needsName ? (
        <>
          <label htmlFor="join-name" className="text-[11px] font-semibold tracking-wider text-muted uppercase">
            Your name
          </label>
          <input
            id="join-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="What should everyone call you?"
            autoComplete="given-name"
            maxLength={DISPLAY_NAME_INPUT_MAX}
            className="h-12 border-b-2 border-ink bg-transparent font-display text-2xl font-bold outline-none placeholder:text-base placeholder:font-normal placeholder:text-muted"
            aria-invalid={tried && !!fieldError}
            aria-describedby={tried && fieldError ? "join-name-error" : undefined}
          />
          {tried && fieldError && <p id="join-name-error" className="text-sm font-medium text-owe">{fieldError}</p>}
        </>
      ) : (
        <p className="text-sm text-muted">Joining as <strong>{currentProfile?.displayName}</strong>.</p>
      )}
      <button type="submit" disabled={saving || confirmingRestart} className="mt-2 h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60">
        {saving ? "Joining…" : returning ? "Rejoin the trip" : "Join the trip"}
      </button>
      <p className="text-center text-sm text-muted">
        {returning ? "Your earlier trip records stay with this profile." : "No email or download needed."}
      </p>
      {recovery && (
        <div className="flex flex-col gap-2 text-sm text-muted">
          {recovery === "account_deleted" ? (
            <p>This profile’s account no longer exists. You can forget this attempt and use another profile.</p>
          ) : (
            <>
              <p>Your original session may already have joined. You can check My trips with that session.</p>
              <Link href="/" className="font-semibold text-brand">Go to My trips</Link>
            </>
          )}
          {confirmingRestart ? (
            <>
              <p>Forget this attempt on this device? Any earlier membership will stay with its original account.</p>
              {forgetError && <p role="alert">We couldn’t clear the old session. Try again.</p>}
              <button type="button" onClick={restart} disabled={forgetting} className="self-start font-semibold text-owe">Forget this attempt</button>
              <button type="button" onClick={() => setConfirmingRestart(false)} disabled={forgetting} className="self-start font-semibold text-brand">Keep the attempt</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmingRestart(true)} className="self-start font-semibold text-brand">Use another profile</button>
          )}
        </div>
      )}
      {demoTripId && (
        <Link href={`/trips/${demoTripId}/catch-up`} className="text-center text-sm font-semibold text-brand underline-offset-2 hover:underline">
          Preview: see what a late joiner sees
        </Link>
      )}
    </form>
  );
}

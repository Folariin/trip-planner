"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useMutation } from "@/components/useMutation";
import { recoverInviteJoin } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { restoreJoinReceipt } from "@/lib/api/invite-request";

const subscribe = () => () => {};
const empty = () => "";
export function ExpiredInvite({ code }: { code: string }) {
  const { run, busy } = useMutation();
  const [error, setError] = useState("");
  const key = "trip-planner:join:" + code;
  const raw = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key + ":request") ?? ""; } catch { return ""; }
  }, empty);
  const actorId = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
  }, empty);
  const attempt = restoreJoinReceipt(raw, actorId);
  return (
    <main className="flex flex-1 flex-col justify-center gap-4 px-5 py-12">
      <h1 className="font-display text-3xl font-bold">This invitation is unavailable</h1>
      <p className="text-muted">This link may have expired. Ask someone on the trip for the current link.</p>
      {attempt && <button type="button" disabled={busy} className="min-h-11 self-start font-semibold text-brand"
        onClick={() => void run(async () => {
          setError("");
          const result = await recoverInviteJoin(code, attempt);
          if (!result.ok) setError(result.error.message);
          else try {
            sessionStorage.removeItem(key);
            sessionStorage.removeItem(key + ":request");
          } catch { /* The confirmed join remains recoverable. */ }
          return result;
        }, onSuccess.recoverInviteJoin)}>Check earlier join</button>}
      {error && <p role="alert" className="text-sm text-owe">{error}</p>}
      <Link href="/" className="font-semibold text-brand">Go to My trips</Link>
    </main>
  );
}

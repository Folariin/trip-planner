"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation } from "@/components/useMutation";
import { joinTrip } from "@/lib/api";
import { onSuccess } from "@/lib/api/effects";
import { DISPLAY_NAME_INPUT_MAX, checkDisplayName } from "@/lib/displayName";

export function JoinForm({ code, tripId }: { code: string; tripId: string }) {
  const { run, busy: saving } = useMutation();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const check = checkDisplayName(name);
  const error = check.ok ? null : check.message;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!check.ok) return;
    await run(() => joinTrip(code, check.name), onSuccess.joinTrip);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 p-5 pt-4">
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
        aria-invalid={tried && !!error}
        aria-describedby="join-name-error"
      />
      {tried && error && <p id="join-name-error" className="text-sm font-medium text-owe">{error}</p>}
      <button type="submit" disabled={saving} className="mt-2 h-14 rounded-2xl bg-ink text-base font-semibold text-white disabled:opacity-60">
        {saving ? "Joining…" : "Join the trip"}
      </button>
      <p className="text-center text-sm text-muted">No account or download needed.</p>
      <Link href={`/trips/${tripId}/catch-up`} className="text-center text-sm font-semibold text-brand underline-offset-2 hover:underline">
        Preview: see what a late joiner sees
      </Link>
    </form>
  );
}

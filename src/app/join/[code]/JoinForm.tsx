"use client";

import Link from "next/link";
import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { joinTrip } from "@/lib/api";

export function JoinForm({ code, tripId }: { code: string; tripId: string }) {
  const { showResult } = useToast();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const error = name.trim().length === 0 ? "Tell everyone what to call you" : name.length > 50 ? "Keep it under 50 characters" : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (error) return;
    setSaving(true);
    showResult(await joinTrip(code, name.trim()), "You’re in!");
    setSaving(false);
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

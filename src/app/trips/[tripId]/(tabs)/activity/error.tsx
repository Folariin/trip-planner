"use client";

export default function ActivityError({ reset }: { reset: () => void }) {
  return (
    <section className="grid gap-3 rounded-2xl border border-line bg-surface p-4" role="alert">
      <h2 className="font-display text-xl font-bold">Activity couldn’t be loaded</h2>
      <p className="text-sm text-muted">Try again to see the trip’s recorded changes.</p>
      <button type="button" className="min-h-11 rounded-xl bg-ink font-semibold text-white" onClick={reset}>Retry activity</button>
    </section>
  );
}

"use client";

import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-display text-2xl font-bold">Something went wrong</h1>
      <p className="text-muted">This page didn’t load. If you were saving a change, check the latest records or use the pending request recovery before submitting it again.</p>
      <button type="button" onClick={reset} className="h-12 rounded-2xl bg-ink px-6 font-semibold text-white">
        Try again
      </button>
      <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-brand">Back to My Trips</Link>
    </main>
  );
}

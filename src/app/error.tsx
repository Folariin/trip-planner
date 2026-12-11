"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-display text-2xl font-bold">Something went wrong</h1>
      <p className="text-muted">Nothing was lost. Try again, and if it keeps happening, tell whoever runs this app.</p>
      <button type="button" onClick={reset} className="h-12 rounded-2xl bg-ink px-6 font-semibold text-white">
        Try again
      </button>
    </main>
  );
}

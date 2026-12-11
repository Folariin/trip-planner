import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-display text-2xl font-bold">We couldn’t find that</h1>
      <p className="text-muted">The trip or invite link may have changed. Ask whoever sent it for a new link.</p>
      <Link href="/" className="flex h-12 items-center rounded-2xl bg-ink px-6 font-semibold text-white">
        Go to my trips
      </Link>
    </main>
  );
}

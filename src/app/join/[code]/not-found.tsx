import Link from "next/link";

export default function InviteNotFound() {
  return (
    <main className="flex flex-1 flex-col justify-center gap-4 px-5 py-12">
      <h1 className="font-display text-3xl font-bold">This invitation is unavailable</h1>
      <p className="text-muted">Check the link or ask someone on the trip to send it again.</p>
      <Link href="/" className="font-semibold text-brand">Go to My trips</Link>
    </main>
  );
}

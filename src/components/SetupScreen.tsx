import Link from "next/link";
import type { AppDataStatus, Feature } from "@/lib/api/status";

const WHAT: Record<Feature, string> = {
  identity: "Your profile isn’t",
  trips: "Trips aren’t",
  itinerary: "Editing the itinerary isn’t",
  invitations: "Invite links aren’t",
  inviteManagement: "Invite management isn’t",
  expenses: "Recording costs isn’t",
  settlements: "Recording and confirming payments isn’t",
  participation: "Changing activity participation isn’t",
  leaving: "Leaving a trip isn’t",
  emailLinking: "Linking an email isn’t",
  catchUp: "Catch up isn’t",
};

/**
 * Shown instead of the app when it can't load data. It names the problem and never shows
 * sample data in its place. Lists variable names only, never their values.
 */
export function SetupScreen({ status }: { status: Exclude<AppDataStatus, { state: "ready" }> }) {
  return (
    <main className="flex flex-1 flex-col justify-center gap-5 px-6 py-12">
      {status.state === "misconfigured" ? (
        <>
          <h1 className="font-display text-2xl font-bold">The app isn’t configured correctly</h1>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-ink-soft">
            {status.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Set these in the environment (Vercel → Settings → Environment variables, or <code>.env.local</code>) and
            redeploy. See <code>docs/ARCHITECTURE.md</code>.
          </p>
        </>
      ) : (
        <>
          <h1 className="font-display text-2xl font-bold">Not connected to the database yet</h1>
          <p className="text-ink-soft">
            {WHAT[status.feature]} connected to the database yet. That’s coming in a later release.
          </p>
          <Link href="/" className="font-semibold text-brand underline-offset-2 hover:underline">
            Go to the home page
          </Link>
          <p className="text-sm text-muted">
            To try the app with sample data in the meantime, set <code>NEXT_PUBLIC_DATA_SOURCE=demo</code>. Sample data is
            never used unless that’s set.
          </p>
        </>
      )}
    </main>
  );
}

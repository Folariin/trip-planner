import type { AppDataStatus } from "@/lib/api/status";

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
            This build reads from Supabase, but loading trips from the database isn’t built yet. It arrives in the next
            releases.
          </p>
          <p className="text-sm text-muted">
            To try the app with sample data in the meantime, set <code>NEXT_PUBLIC_DATA_SOURCE=demo</code>. Sample data is
            never used unless that’s set.
          </p>
        </>
      )}
    </main>
  );
}

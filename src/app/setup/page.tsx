import { redirect } from "next/navigation";
import { SetupScreen } from "@/components/SetupScreen";
import { appDataStatus } from "@/lib/api/status";

export const dynamic = "force-dynamic";

/**
 * The proxy rewrites every request here while the app can't load data (misconfigured, or
 * Supabase reads not built yet), so no page runs its reads and nothing falls back to sample data.
 */
export default function SetupPage() {
  const status = appDataStatus();
  if (status.state === "ready") redirect("/");
  return <SetupScreen status={status} />;
}

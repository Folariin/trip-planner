import { redirect } from "next/navigation";
import { SetupScreen } from "@/components/SetupScreen";
import { appDataStatus, isFeature } from "@/lib/api/status";

export const dynamic = "force-dynamic";

/**
 * The proxy rewrites a page here when the app is misconfigured, or when the page's feature isn't
 * connected to Supabase yet (?feature=…), so that page's reads never run and nothing falls back to
 * sample data.
 */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ feature?: string | string[] }> }) {
  const { feature } = await searchParams;
  const status = appDataStatus(isFeature(feature) ? feature : null);
  if (status.state === "ready") redirect("/");
  return <SetupScreen status={status} />;
}

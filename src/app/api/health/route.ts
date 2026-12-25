import { createClient } from "@supabase/supabase-js";
import { getDataSource, getSupabaseConfig } from "@/lib/config";
import type { Database } from "@/lib/supabase/database.types";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  let healthy = false;
  try {
    if (getDataSource() === "supabase") {
      const { url, key } = getSupabaseConfig();
      const client = createClient<Database>(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data, error } = await client.rpc("check_database_health").abortSignal(AbortSignal.timeout(4500));
      healthy = !error && data === true;
    }
  } catch {
    // Public probes expose only readiness, including for configuration errors.
  }
  return Response.json(
    { status: healthy ? "ok" : "unavailable" },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "@/lib/config";
import type { Database } from "./database.types";

/**
 * Supabase client for Client Components (runs in the browser), typed with the generated schema.
 * Throws ConfigError if Supabase isn't configured; it never falls back to sample data.
 */
export function createClient() {
  const { url, key } = getSupabaseConfig();
  return createBrowserClient<Database>(url, key);
}

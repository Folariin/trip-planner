import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseConfig } from "@/lib/config";
import type { Database } from "./database.types";

/**
 * Refreshes the Supabase session for this request, if there is one, and passes the refreshed
 * cookies both to the page being rendered and back to the browser.
 *
 * When auth cookies change, @supabase/ssr also hands over headers (Cache-Control: no-store, …)
 * that stop a CDN from caching the response, otherwise one user's session could be served to
 * another. They're always copied onto the response.
 */
export async function refreshSession(request: NextRequest, config: SupabaseConfig): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(config.url, config.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Nothing may run between creating the client and this call (Supabase's guidance): it
  // validates the access token and refreshes it if it has expired.
  await supabase.auth.getClaims();

  return response;
}

import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/config";
import { appDataStatus } from "@/lib/api/status";
import { refreshSession } from "@/lib/supabase/proxy";

/**
 * Runs before every page (Next.js 16 "proxy", formerly middleware).
 *
 * 1. If the app can't load data (misconfigured, or Supabase reads not built yet), every page is
 *    rewritten to /setup, which explains why. No page runs its reads, and nothing falls back to
 *    sample data.
 * 2. In demo mode there's no session to refresh.
 * 3. In Supabase mode, the session is refreshed so pages always see a valid one.
 */
export async function proxy(request: NextRequest) {
  const status = appDataStatus();

  if (status.state !== "ready") {
    if (request.nextUrl.pathname === "/setup") return NextResponse.next();
    return NextResponse.rewrite(new URL("/setup", request.url));
  }

  if (status.dataSource === "demo") return NextResponse.next();

  try {
    return await refreshSession(request, getSupabaseConfig());
  } catch {
    // Supabase unreachable: let the page render. Its own reads will fail and show an error;
    // there is no fallback to sample data.
    return NextResponse.next({ request });
  }
}

export const config = {
  // Everything except static files and images.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};

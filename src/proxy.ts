import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/config";
import { appDataStatus, featureForPath } from "@/lib/api/status";
import { refreshSession } from "@/lib/supabase/proxy";

/**
 * Runs before every page (Next.js 16 "proxy", formerly middleware).
 *
 * 1. If a page can't load its data (the app is misconfigured, or the page's feature isn't connected
 *    to Supabase yet), it's rewritten to /setup, which explains why. That page's reads never run,
 *    and nothing falls back to sample data. Connected features (see SUPABASE_FEATURES) work.
 * 2. In demo mode there's no session to refresh.
 * 3. In Supabase mode, the session is refreshed so pages always see a valid one.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Readiness owns its status and must never be rewritten to the setup page.
  if (pathname === "/api/health") return NextResponse.next();
  const status = appDataStatus(featureForPath(pathname));

  if (status.state !== "ready") {
    if (pathname === "/setup") return NextResponse.next();
    const setup = new URL("/setup", request.url);
    if (status.state === "not-connected") setup.searchParams.set("feature", status.feature);
    return NextResponse.rewrite(setup);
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

/**
 * The proxy's session refresh (src/lib/supabase/proxy.ts) against the local stack's Auth:
 * an expired session in the request cookies comes back refreshed, with no-store headers.
 */
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { refreshSession } from "@/lib/supabase/proxy";
import { expire, signedInCookies, type Jar } from "./cookies";
import { localStack } from "./local-stack";

const cookieHeader = (jar: Jar) => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

describe("session refresh in the proxy", () => {
  it("refreshes an expired session and marks the response as not cacheable", async () => {
    const jar = expire(await signedInCookies());
    const request = new NextRequest("http://localhost:3000/", { headers: { cookie: cookieHeader(jar) } });

    const response = await refreshSession(request, localStack());

    const refreshed = response.cookies.getAll().filter((c) => c.name.includes("-auth-token"));
    expect(refreshed.length).toBeGreaterThan(0);
    expect(refreshed.some((c) => c.value && c.value !== jar.get(c.name))).toBe(true);
    expect(response.headers.get("cache-control")).toMatch(/no-store/);
  });

  it("leaves a request with no session alone", async () => {
    const response = await refreshSession(new NextRequest("http://localhost:3000/"), localStack());
    expect(response.cookies.getAll().filter((c) => c.name.includes("-auth-token"))).toEqual([]);
    expect(response.headers.get("cache-control")).toBeNull();
  });
});

describe("the local-stack guard", () => {
  it("refuses to run against a hosted project", async () => {
    const saved = process.env.SUPABASE_TEST_URL;
    process.env.SUPABASE_TEST_URL = "https://abcdefghijklmnopqrst.supabase.co";
    try {
      expect(() => localStack()).toThrow(/only run against the local stack/);
    } finally {
      if (saved === undefined) delete process.env.SUPABASE_TEST_URL;
      else process.env.SUPABASE_TEST_URL = saved;
    }
  });
});

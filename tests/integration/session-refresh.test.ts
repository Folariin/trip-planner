/**
 * The proxy's session refresh (src/lib/supabase/proxy.ts) against the local stack's Auth:
 * an expired session in the request cookies comes back refreshed, with no-store headers.
 */
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { refreshSession } from "@/lib/supabase/proxy";
import { localStack } from "./local-stack";

type Jar = Map<string, string>;

/** Signs in anonymously with @supabase/ssr itself, so the cookies are in the library's own format. */
async function signedInCookies(): Promise<Jar> {
  const { url, key } = localStack();
  const jar: Jar = new Map();
  const client = createServerClient(url, key, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await client.auth.signInAnonymously();
  if (error) throw error;
  return jar;
}

/** Rewrites the stored session so it looks expired, which makes the next request refresh it. */
function expire(jar: Jar): Jar {
  const name = [...jar.keys()].find((k) => /-auth-token(\.0)?$/.test(k));
  if (!name) throw new Error("No auth cookie was set");
  const base = name.replace(/\.0$/, "");
  const chunks = [...jar.keys()].filter((k) => k === base || k.startsWith(`${base}.`)).sort();
  const raw = chunks.map((k) => jar.get(k)!).join("");
  const prefix = "base64-";
  const encoded = raw.startsWith(prefix);
  const session = JSON.parse(encoded ? Buffer.from(raw.slice(prefix.length), "base64url").toString("utf8") : raw);
  session.expires_at = Math.floor(Date.now() / 1000) - 60;
  const out: Jar = new Map([...jar].filter(([k]) => !chunks.includes(k)));
  const json = JSON.stringify(session);
  out.set(base, encoded ? prefix + Buffer.from(json, "utf8").toString("base64url") : json);
  return out;
}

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

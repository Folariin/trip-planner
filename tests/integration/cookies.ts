/**
 * A "device" for integration tests: an in-memory cookie jar used through @supabase/ssr, the way
 * the browser's cookies are. Each new client on the same jar is like reloading the page or
 * reopening the app; two clients on one jar are like two tabs.
 */
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/lib/supabase/database.types";
import { localStack } from "./local-stack";

export type Jar = Map<string, string>;

export function clientFor(jar: Jar, url = localStack().url) {
  return createServerClient<Database>(url, localStack().key, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
}

export const hasAuthCookie = (jar: Jar) => [...jar.keys()].some((k) => k.includes("-auth-token"));

/** Signs in anonymously with @supabase/ssr itself, so the cookies are in the library's own format. */
export async function signedInCookies(): Promise<Jar> {
  const jar: Jar = new Map();
  const { error } = await clientFor(jar).auth.signInAnonymously();
  if (error) throw error;
  return jar;
}

/** Rewrites the stored session in place: the session object goes through `change`. */
function rewriteSession(jar: Jar, change: (session: Record<string, unknown>) => void): Jar {
  const name = [...jar.keys()].find((k) => /-auth-token(\.0)?$/.test(k));
  if (!name) throw new Error("No auth cookie was set");
  const base = name.replace(/\.0$/, "");
  const chunks = [...jar.keys()].filter((k) => k === base || k.startsWith(`${base}.`)).sort();
  const raw = chunks.map((k) => jar.get(k)!).join("");
  const prefix = "base64-";
  const encoded = raw.startsWith(prefix);
  const session = JSON.parse(encoded ? Buffer.from(raw.slice(prefix.length), "base64url").toString("utf8") : raw);
  change(session);
  const out: Jar = new Map([...jar].filter(([k]) => !chunks.includes(k)));
  const json = JSON.stringify(session);
  out.set(base, encoded ? prefix + Buffer.from(json, "utf8").toString("base64url") : json);
  return out;
}

/** Makes the stored session look expired, so the next use refreshes it. */
export const expire = (jar: Jar): Jar =>
  rewriteSession(jar, (s) => {
    s.expires_at = Math.floor(Date.now() / 1000) - 60;
  });

/** An expired session with a malformed refresh token, which Auth refuses (validation_failed). */
export const malformRefreshToken = (jar: Jar): Jar =>
  rewriteSession(jar, (s) => {
    s.expires_at = Math.floor(Date.now() / 1000) - 60;
    s.refresh_token = "not-a-real-refresh-token";
  });

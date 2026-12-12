/**
 * Which kind of Supabase API key a value is, without trusting its variable name.
 *
 * Only two kinds may ever reach the browser:
 * - publishable keys (`sb_publishable_…`)
 * - legacy anon keys (JWTs whose `role` claim is `anon`)
 * Secret keys (`sb_secret_…`) and legacy service-role keys bypass Row Level Security and must
 * never be in a `NEXT_PUBLIC_*` variable: Next.js copies those into the JavaScript it serves.
 *
 * No imports, so next.config.ts can use it to stop a build before a privileged key ships.
 * Nothing here returns or logs a key's value.
 */

export type KeyKind = "publishable" | "anon" | "secret" | "service_role" | "unknown";

/** The claims of a JWT-shaped string, or null. Doesn't verify the signature (not needed to classify). */
function jwtClaims(value: string): Record<string, unknown> | null {
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const claims: unknown = JSON.parse(json);
    return claims && typeof claims === "object" ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function classifyKey(raw: string): KeyKind {
  const value = raw.trim();
  if (value.startsWith("sb_publishable_")) return "publishable";
  if (value.startsWith("sb_secret_")) return "secret";
  const claims = jwtClaims(value);
  if (claims?.role === "anon") return "anon";
  if (claims?.role === "service_role") return "service_role";
  return "unknown";
}

export const isPublicKey = (kind: KeyKind) => kind === "publishable" || kind === "anon";
export const isPrivilegedKey = (kind: KeyKind) => kind === "secret" || kind === "service_role";

/** The project ref a legacy JWT key was issued for, if it says. */
export function keyProjectRef(raw: string): string | null {
  const ref = jwtClaims(raw.trim())?.ref;
  return typeof ref === "string" ? ref : null;
}

/**
 * Names of `NEXT_PUBLIC_*` variables holding a secret or service-role key (or containing one),
 * whatever the variable is called. Names only, never values.
 */
export function privilegedPublicVariables(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([name, value]) => {
      if (!name.startsWith("NEXT_PUBLIC_") || !value) return false;
      return value.includes("sb_secret_") || isPrivilegedKey(classifyKey(value));
    })
    .map(([name]) => name)
    .sort();
}

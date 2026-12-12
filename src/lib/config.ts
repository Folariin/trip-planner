/**
 * App configuration from environment variables, validated in one place.
 *
 * Data source:
 *   NEXT_PUBLIC_DATA_SOURCE = "supabase" (default) | "demo"
 *   - supabase: real data. If it's misconfigured or a request fails, the app shows an error.
 *     It never falls back to sample data.
 *   - demo: the built-in sample trips, with a banner. Only when set explicitly.
 *
 * Supabase (needed in supabase mode; public by design, Row Level Security protects the data):
 *   NEXT_PUBLIC_SUPABASE_URL
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, or the older NEXT_PUBLIC_SUPABASE_ANON_KEY
 *
 * Variables are read with literal `process.env.NEXT_PUBLIC_…` expressions so Next.js can inline
 * them into browser code at build time.
 */

export type DataSource = "supabase" | "demo";

export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Configuration problem: ${problems.join("; ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

export interface PublicEnv {
  dataSource?: string;
  supabaseUrl?: string;
  publishableKey?: string;
  anonKey?: string;
}

export function readPublicEnv(): PublicEnv {
  return {
    dataSource: process.env.NEXT_PUBLIC_DATA_SOURCE,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

const blank = (v: string | undefined) => !v || v.trim() === "";

export function getDataSource(env: PublicEnv = readPublicEnv()): DataSource {
  const raw = env.dataSource?.trim().toLowerCase();
  if (!raw || raw === "supabase") return "supabase";
  if (raw === "demo") return "demo";
  throw new ConfigError([`NEXT_PUBLIC_DATA_SOURCE must be "supabase" or "demo", not "${env.dataSource}"`]);
}

export interface SupabaseConfig {
  url: string;
  key: string;
}

/** The Supabase URL and key, or a ConfigError naming exactly what's missing or wrong (never the values). */
export function getSupabaseConfig(env: PublicEnv = readPublicEnv()): SupabaseConfig {
  const problems: string[] = [];
  const key = blank(env.publishableKey) ? env.anonKey : env.publishableKey;

  if (blank(env.supabaseUrl)) {
    problems.push("NEXT_PUBLIC_SUPABASE_URL is not set");
  } else {
    let url: URL | null = null;
    try {
      url = new URL(env.supabaseUrl!.trim());
    } catch {
      problems.push("NEXT_PUBLIC_SUPABASE_URL is not a valid URL");
    }
    if (url) {
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
        problems.push("NEXT_PUBLIC_SUPABASE_URL must use https (http is only allowed for localhost)");
      }
    }
  }
  if (blank(key)) problems.push("Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY)");

  if (problems.length) throw new ConfigError(problems);
  return { url: env.supabaseUrl!.trim().replace(/\/+$/, ""), key: key!.trim() };
}

export type ConfigStatus =
  | { ok: true; dataSource: DataSource }
  | { ok: false; dataSource: DataSource | null; problems: string[] };

/** Everything the current data source needs, checked without throwing. */
export function checkConfig(env: PublicEnv = readPublicEnv()): ConfigStatus {
  let dataSource: DataSource;
  try {
    dataSource = getDataSource(env);
  } catch (e) {
    return { ok: false, dataSource: null, problems: e instanceof ConfigError ? e.problems : [String(e)] };
  }
  if (dataSource === "demo") return { ok: true, dataSource };
  try {
    getSupabaseConfig(env);
    return { ok: true, dataSource };
  } catch (e) {
    return { ok: false, dataSource, problems: e instanceof ConfigError ? e.problems : [String(e)] };
  }
}

export const isDemoMode = (env: PublicEnv = readPublicEnv()): boolean => {
  try {
    return getDataSource(env) === "demo";
  } catch {
    return false;
  }
};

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
 *   NEXT_PUBLIC_SUPABASE_URL                     https://<project-ref>.supabase.co, or the local stack
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY         or the legacy NEXT_PUBLIC_SUPABASE_ANON_KEY
 *   NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF  the production project's ref, in every environment
 *
 * Environment isolation: only a Vercel Production deployment (NEXT_PUBLIC_VERCEL_ENV=production,
 * set by Vercel) may use the production project, and it must. Previews, local development and
 * anything not on Vercel are refused if they point at production.
 *
 * Error messages name variables and what's wrong with them, never their values.
 *
 * Variables are read with literal `process.env.NEXT_PUBLIC_…` expressions so Next.js can inline
 * them into browser code at build time.
 */

import { classifyKey, isPrivilegedKey, isPublicKey, keyProjectRef } from "./supabase/keys";

export type DataSource = "supabase" | "demo";
export type AppEnvironment = "production" | "preview" | "development";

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
  productionProjectRef?: string;
  vercelEnv?: string;
}

export function readPublicEnv(): PublicEnv {
  return {
    dataSource: process.env.NEXT_PUBLIC_DATA_SOURCE,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    productionProjectRef: process.env.NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF,
    vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
  };
}

const blank = (v: string | undefined) => !v || v.trim() === "";
const PROJECT_REF = /^[a-z]{20}$/;
const HOSTED_URL = /^([a-z]{20})\.supabase\.co$/;

export function getDataSource(env: PublicEnv = readPublicEnv()): DataSource {
  const raw = env.dataSource?.trim().toLowerCase();
  if (!raw || raw === "supabase") return "supabase";
  if (raw === "demo") return "demo";
  throw new ConfigError(['NEXT_PUBLIC_DATA_SOURCE must be "supabase" or "demo"']);
}

/**
 * Where this build is running. Only Vercel Production counts as production; a Vercel custom
 * environment counts as preview; anything not on Vercel (local, CI) is development.
 */
export function getAppEnvironment(env: PublicEnv = readPublicEnv()): AppEnvironment {
  const vercel = env.vercelEnv?.trim();
  if (!vercel) return "development";
  if (vercel === "production") return "production";
  if (vercel === "development") return "development";
  return "preview";
}

export interface SupabaseConfig {
  url: string;
  key: string;
}

/** Which project a URL points at: its ref, "local", or null if it isn't a recognised Supabase URL. */
function projectOf(url: URL): string | "local" | null {
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return "local";
  return HOSTED_URL.exec(url.hostname)?.[1] ?? null;
}

/**
 * The Supabase URL and key, or a ConfigError naming what's missing or wrong (never the values).
 * Refuses privileged keys, and any project that doesn't belong to this environment.
 */
export function getSupabaseConfig(env: PublicEnv = readPublicEnv()): SupabaseConfig {
  const problems: string[] = [];
  const appEnv = getAppEnvironment(env);

  // Keys: every key variable that's set must hold a public key, even the one not in use.
  const keyVars: [string, string | undefined][] = [
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", env.publishableKey],
    ["NEXT_PUBLIC_SUPABASE_ANON_KEY", env.anonKey],
  ];
  for (const [name, value] of keyVars) {
    if (blank(value)) continue;
    const kind = classifyKey(value!);
    if (isPrivilegedKey(kind)) {
      problems.push(
        `${name} holds a secret or service-role key, which bypasses Row Level Security. ` +
          "Replace it with the publishable (or anon) key and rotate the secret key in Supabase",
      );
    } else if (!isPublicKey(kind)) {
      problems.push(`${name} isn't a Supabase publishable key (sb_publishable_…) or legacy anon key`);
    }
  }
  const key = blank(env.publishableKey) ? env.anonKey : env.publishableKey;
  if (blank(key)) problems.push("Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY)");

  // Production ref: needed to tell production apart, unless the app only talks to the local stack.
  const prodRef = env.productionProjectRef?.trim();
  const prodRefValid = !!prodRef && PROJECT_REF.test(prodRef);

  // URL and environment isolation.
  let project: string | "local" | null = null;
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
      project = projectOf(url);
      if (project === null) {
        problems.push("NEXT_PUBLIC_SUPABASE_URL must be a project URL (https://<project-ref>.supabase.co) or the local stack");
      } else if (project === "local") {
        if (url.protocol !== "http:" && url.protocol !== "https:") problems.push("NEXT_PUBLIC_SUPABASE_URL must use http or https");
        if (appEnv !== "development") {
          problems.push(`NEXT_PUBLIC_SUPABASE_URL points at a local stack, which only local development can use (this is a ${appEnv} deployment)`);
        }
      } else {
        if (url.protocol !== "https:") problems.push("NEXT_PUBLIC_SUPABASE_URL must use https (http is only allowed for the local stack)");
        if (blank(prodRef)) {
          problems.push("Set NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF, so the app can tell production apart and keep other environments off it");
        } else if (!prodRefValid) {
          problems.push("NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF isn't a project ref (20 lowercase letters)");
        } else if (appEnv === "production" && project !== prodRef) {
          problems.push("This is the production deployment, but NEXT_PUBLIC_SUPABASE_URL isn't the production project");
        } else if (appEnv !== "production" && project === prodRef) {
          problems.push(
            `NEXT_PUBLIC_SUPABASE_URL points at the production project, but this is a ${appEnv} deployment. ` +
              "Use the development project; only Vercel Production may use production",
          );
        }
      }
    }
  }

  // A legacy JWT key says which project it belongs to; it must be the URL's.
  if (!blank(key) && project && project !== "local") {
    const keyRef = keyProjectRef(key!);
    if (keyRef && keyRef !== project) problems.push("The Supabase key belongs to a different project than NEXT_PUBLIC_SUPABASE_URL");
  }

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
    return { ok: false, dataSource: null, problems: e instanceof ConfigError ? e.problems : ["The data source configuration couldn't be read"] };
  }
  if (dataSource === "demo") return { ok: true, dataSource };
  try {
    getSupabaseConfig(env);
    return { ok: true, dataSource };
  } catch (e) {
    return { ok: false, dataSource, problems: e instanceof ConfigError ? e.problems : ["The Supabase configuration couldn't be read"] };
  }
}

export const isDemoMode = (env: PublicEnv = readPublicEnv()): boolean => {
  try {
    return getDataSource(env) === "demo";
  } catch {
    return false;
  }
};

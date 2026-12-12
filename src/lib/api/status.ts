/**
 * Whether the app can load data with the current configuration, feature by feature. Small and
 * dependency-free so the proxy (src/proxy.ts) can check it before any page renders.
 *
 * In Supabase mode a feature is usable only once its reads are connected. Its pages are
 * rewritten to /setup until then; nothing falls back to sample data. Demo mode has every feature.
 */
import { checkConfig } from "../config";

export type Feature = "identity" | "trips" | "invitations";

/** Which features read from Supabase so far. Flip one to true in the PR that connects it. */
export const SUPABASE_FEATURES: Readonly<Record<Feature, boolean>> = {
  identity: true, // PR C: anonymous sign-in, your name, getCurrentUser
  trips: false, // PR D: create trip, My trips, trip pages (read-only plan and money)
  invitations: false, // PR E: invite link preview and joining
};

export const FEATURES: readonly Feature[] = ["identity", "trips", "invitations"];
export const isFeature = (value: unknown): value is Feature => FEATURES.includes(value as Feature);

/** The feature a page belongs to. Null for pages that read nothing (/setup, not-found). */
export function featureForPath(pathname: string): Feature | null {
  if (pathname === "/") return "identity";
  if (pathname === "/trips" || pathname.startsWith("/trips/")) return "trips";
  if (pathname === "/join" || pathname.startsWith("/join/")) return "invitations";
  return null;
}

export type AppDataStatus =
  | { state: "ready"; dataSource: "demo" | "supabase" }
  | { state: "misconfigured"; problems: string[] }
  | { state: "not-connected"; feature: Feature };

/** The status for a feature (or, with null, for the configuration alone). */
export function appDataStatus(
  feature: Feature | null = null,
  features: Readonly<Record<Feature, boolean>> = SUPABASE_FEATURES,
): AppDataStatus {
  const status = checkConfig();
  if (!status.ok) return { state: "misconfigured", problems: status.problems };
  if (status.dataSource === "supabase" && feature && !features[feature]) return { state: "not-connected", feature };
  return { state: "ready", dataSource: status.dataSource };
}

/** Whether a feature can be shown right now. */
export const isConnected = (feature: Feature, features?: Readonly<Record<Feature, boolean>>) =>
  appDataStatus(feature, features).state === "ready";

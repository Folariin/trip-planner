/**
 * Whether the app can load data with the current configuration, feature by feature. Small and
 * dependency-free so the proxy (src/proxy.ts) can check it before any page renders.
 *
 * In Supabase mode a feature is usable only once its reads are connected. Its pages are
 * rewritten to /setup until then; nothing falls back to sample data. Demo mode has every feature.
 */
import { checkConfig } from "../config";

export const FEATURES = [
  "identity", "trips", "itinerary", "invitations", "inviteManagement", "expenses",
  "settlements", "participation", "leaving", "emailLinking", "catchUp",
] as const;

export type Feature = (typeof FEATURES)[number];

/** Which features read from Supabase so far. Flip one to true in the PR that connects it. */
export const SUPABASE_FEATURES: Readonly<Record<Feature, boolean>> = {
  identity: true, // PR C: anonymous sign-in, your name, getCurrentUser
  trips: true, // PR D: create trip, My trips, trip pages (read-only plan and money)
  itinerary: true,
  invitations: true, // Invite links, preview, and joining
  inviteManagement: false,
  expenses: false,
  settlements: false,
  participation: false,
  leaving: false,
  emailLinking: false,
  catchUp: false,
};

export const isFeature = (value: unknown): value is Feature => FEATURES.some((feature) => feature === value);

/** The feature a page belongs to. Null for pages that read nothing (/setup, not-found). */
export function featureForPath(pathname: string): Feature | null {
  if (pathname === "/") return "identity";
  if (/^\/trips\/[^/]+\/add-cost\/?$/.test(pathname)) return "expenses";
  if (/^\/trips\/[^/]+\/catch-up\/?$/.test(pathname)) return "catchUp";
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

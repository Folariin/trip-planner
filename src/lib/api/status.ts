/**
 * Whether the app can load data with the current configuration. Small and dependency-free so
 * the proxy (src/proxy.ts) can check it before any page renders.
 */
import { checkConfig } from "../config";
import { SUPABASE_READS_CONNECTED } from "./sources/supabase";

export type AppDataStatus =
  | { state: "ready"; dataSource: "demo" | "supabase" }
  | { state: "misconfigured"; problems: string[] }
  | { state: "not-connected" };

export function appDataStatus(readsConnected: boolean = SUPABASE_READS_CONNECTED): AppDataStatus {
  const status = checkConfig();
  if (!status.ok) return { state: "misconfigured", problems: status.problems };
  if (status.dataSource === "supabase" && !readsConnected) return { state: "not-connected" };
  return { state: "ready", dataSource: status.dataSource };
}

/**
 * Reads, for server components only. They go to the configured data source:
 * Supabase by default, or the sample trips when NEXT_PUBLIC_DATA_SOURCE=demo.
 *
 * There is no fallback: if Supabase is misconfigured or a read fails, the error propagates and
 * the page shows an error. Sample data appears only in explicit demo mode.
 *
 * Keep this module out of client components ("use client"): the Supabase reads use the
 * cookie-based server client.
 */
import { checkConfig, getDataSource, ConfigError } from "../config";
import type { DataReads } from "./reads";
import { demoReads } from "./sources/demo";
import { supabaseReads } from "./sources/supabase";


/** The reads for the configured data source. Throws ConfigError if the configuration is invalid. */
export function dataReads(): DataReads {
  const status = checkConfig();
  if (!status.ok) throw new ConfigError(status.problems);
  return getDataSource() === "demo" ? demoReads : supabaseReads;
}

export { appDataStatus, isConnected, type AppDataStatus, type Feature } from "./status";

// Async, so a configuration problem is always a rejected promise, like any other failed read.
export const getCurrentUser: DataReads["getCurrentUser"] = async () => dataReads().getCurrentUser();
export const listMyTrips: DataReads["listMyTrips"] = async () => dataReads().listMyTrips();
export const getTrip: DataReads["getTrip"] = async (tripId) => dataReads().getTrip(tripId);
export const getFormerTrip: DataReads["getFormerTrip"] = async (id, before) => dataReads().getFormerTrip(id, before);
export const getFormerPaymentNames: DataReads["getFormerPaymentNames"] = async (id) => dataReads().getFormerPaymentNames(id);
export const getTripPreview: DataReads["getTripPreview"] = async (code) => dataReads().getTripPreview(code);
export const getInviteMembership: DataReads["getInviteMembership"] = async (code) => dataReads().getInviteMembership(code);
export const getInvite: DataReads["getInvite"] = async (id) => dataReads().getInvite(id);
export const listItems: DataReads["listItems"] = async (tripId) => dataReads().listItems(tripId);
export const listExpenses: DataReads["listExpenses"] = async (tripId) => dataReads().listExpenses(tripId);
export const listSettlements: DataReads["listSettlements"] = async (tripId) => dataReads().listSettlements(tripId);

export const listActivity: DataReads["listActivity"] = async (tripId, before) => dataReads().listActivity(tripId, before);

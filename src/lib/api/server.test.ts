import { afterEach, describe, expect, it } from "vitest";
import { sampleUser } from "./sample-data";
import { appDataStatus, getCurrentUser, getTrip, getTripPreview, isConnected, listMyTrips } from "./server";
import { featureForPath, isFeature, SUPABASE_FEATURES } from "./status";

const KEYS = [
  "NEXT_PUBLIC_DATA_SOURCE",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF",
  "NEXT_PUBLIC_VERCEL_ENV",
] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, values);
}
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const SUPABASE = { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF: "prodprodprodprodprod" };

describe("reads never fall back to sample data", () => {
  it("when misconfigured, reads fail with the problem, not sample data", async () => {
    setEnv({});
    await expect(getTrip("lisbon")).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL is not set/);
    await expect(getTripPreview("lisbon-demo")).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL is not set/);
    setEnv({ NEXT_PUBLIC_DATA_SOURCE: "sample" });
    await expect(listMyTrips()).rejects.toThrow(/NEXT_PUBLIC_DATA_SOURCE/);
  });

  it("a preview pointed at the production project fails, without sample data", async () => {
    setEnv({ ...SUPABASE, NEXT_PUBLIC_SUPABASE_URL: "https://prodprodprodprodprod.supabase.co", NEXT_PUBLIC_VERCEL_ENV: "preview" });
    await expect(getTrip("lisbon")).rejects.toThrow(/points at the production project/);
    expect(appDataStatus()).toEqual({ state: "misconfigured", problems: [expect.stringContaining("points at the production project")] });
  });

  it("returns sample data only in explicit demo mode", async () => {
    setEnv({ NEXT_PUBLIC_DATA_SOURCE: "demo" });
    expect((await getCurrentUser())?.id).toBe(sampleUser.id);
    expect((await getTrip("lisbon"))?.name).toBe("Lisbon long weekend");
  });
});

describe("appDataStatus", () => {
  it("is ready in demo mode without Supabase settings", () => {
    setEnv({ NEXT_PUBLIC_DATA_SOURCE: "demo" });
    expect(appDataStatus()).toEqual({ state: "ready", dataSource: "demo" });
  });

  it("in Supabase mode, is ready only for connected features", () => {
    setEnv(SUPABASE);
    expect(appDataStatus("identity")).toEqual({ state: "ready", dataSource: "supabase" });
    expect(appDataStatus("trips")).toEqual({ state: "ready", dataSource: "supabase" });
    expect(appDataStatus("invitations")).toEqual({ state: "ready", dataSource: "supabase" });
    expect(appDataStatus("inviteManagement")).toEqual({ state: "not-connected", feature: "inviteManagement" });
    expect(appDataStatus("catchUp")).toEqual({ state: "ready", dataSource: "supabase" });
    expect(appDataStatus("inviteManagement")).toEqual({ state: "not-connected", feature: "inviteManagement" });
    expect(appDataStatus(null)).toEqual({ state: "ready", dataSource: "supabase" });
    expect(isConnected("identity")).toBe(true);
    expect(isConnected("trips")).toBe(true);
    expect(appDataStatus("inviteManagement", { ...SUPABASE_FEATURES, inviteManagement: true })).toEqual({ state: "ready", dataSource: "supabase" });
  });

  it("in demo mode, every feature is available", () => {
    setEnv({ NEXT_PUBLIC_DATA_SOURCE: "demo" });
    expect(isConnected("trips")).toBe(true);
    expect(isConnected("invitations")).toBe(true);
    expect(isConnected("expenses")).toBe(true);
    expect(isConnected("catchUp")).toBe(true);
  });

  it("is misconfigured, with the problems, when settings are missing", () => {
    setEnv({});
    expect(appDataStatus().state).toBe("misconfigured");
    expect(appDataStatus("identity").state).toBe("misconfigured");
  });
});

describe("which feature a page belongs to", () => {
  it("maps routes to features", () => {
    expect(featureForPath("/")).toBe("identity");
    expect(featureForPath("/trips/new")).toBe("trips");
    expect(featureForPath("/trips/abc/plan")).toBe("trips");
    expect(featureForPath("/join/lisbon-demo")).toBe("invitations");
    expect(featureForPath("/setup")).toBeNull();
    expect(featureForPath("/tripsy")).toBeNull();
  });

  it("accepts only known feature names (from the setup page's query)", () => {
    expect(isFeature("trips")).toBe(true);
    expect(isFeature("admin")).toBe(false);
    expect(isFeature(["trips"])).toBe(false);
  });
});

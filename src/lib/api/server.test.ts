import { afterEach, describe, expect, it } from "vitest";
import { sampleUser } from "./sample-data";
import { NotConnectedError, appDataStatus, getCurrentUser, getTrip, listMyTrips } from "./server";
import { appDataStatus as statusWith } from "./status";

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
  it("in Supabase mode, unbuilt reads fail instead of returning sample data", async () => {
    setEnv(SUPABASE);
    await expect(getCurrentUser()).rejects.toBeInstanceOf(NotConnectedError);
    await expect(listMyTrips()).rejects.toBeInstanceOf(NotConnectedError);
    await expect(getTrip("lisbon")).rejects.toBeInstanceOf(NotConnectedError);
  });

  it("when misconfigured, reads fail with the problem, not sample data", async () => {
    setEnv({});
    await expect(getTrip("lisbon")).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL is not set/);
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
    expect((await getCurrentUser()).id).toBe(sampleUser.id);
    expect((await getTrip("lisbon"))?.name).toBe("Lisbon long weekend");
  });
});

describe("appDataStatus", () => {
  it("is ready in demo mode without Supabase settings", () => {
    setEnv({ NEXT_PUBLIC_DATA_SOURCE: "demo" });
    expect(appDataStatus()).toEqual({ state: "ready", dataSource: "demo" });
  });

  it("is not-connected in Supabase mode until the Supabase reads exist", () => {
    setEnv(SUPABASE);
    expect(appDataStatus()).toEqual({ state: "not-connected" });
    expect(statusWith(true)).toEqual({ state: "ready", dataSource: "supabase" });
  });

  it("is misconfigured, with the problems, when settings are missing", () => {
    setEnv({});
    const status = appDataStatus();
    expect(status.state).toBe("misconfigured");
  });
});

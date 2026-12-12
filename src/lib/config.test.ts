import { describe, expect, it } from "vitest";
import { ConfigError, checkConfig, getDataSource, getSupabaseConfig, isDemoMode } from "./config";

const supabase = { supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", publishableKey: "sb_publishable_x" };

describe("data source", () => {
  it("defaults to Supabase", () => {
    expect(getDataSource({})).toBe("supabase");
    expect(getDataSource({ dataSource: "" })).toBe("supabase");
    expect(getDataSource({ dataSource: "supabase" })).toBe("supabase");
  });

  it("uses demo data only when asked explicitly", () => {
    expect(getDataSource({ dataSource: "demo" })).toBe("demo");
    expect(getDataSource({ dataSource: " Demo " })).toBe("demo");
    expect(isDemoMode({ dataSource: "demo" })).toBe(true);
    expect(isDemoMode({})).toBe(false);
  });

  it("rejects anything else instead of guessing", () => {
    expect(() => getDataSource({ dataSource: "sample" })).toThrow(ConfigError);
    expect(isDemoMode({ dataSource: "sample" })).toBe(false);
  });
});

describe("Supabase config", () => {
  it("accepts a URL with a publishable key, or the older anon key", () => {
    expect(getSupabaseConfig(supabase)).toEqual({ url: supabase.supabaseUrl, key: "sb_publishable_x" });
    expect(getSupabaseConfig({ supabaseUrl: supabase.supabaseUrl, anonKey: "anon" }).key).toBe("anon");
  });

  it("prefers the publishable key and trims a trailing slash", () => {
    const c = getSupabaseConfig({ supabaseUrl: `${supabase.supabaseUrl}/`, publishableKey: "pub", anonKey: "anon" });
    expect(c).toEqual({ url: supabase.supabaseUrl, key: "pub" });
  });

  it("allows http only for the local stack", () => {
    expect(getSupabaseConfig({ supabaseUrl: "http://127.0.0.1:54321", anonKey: "k" }).url).toBe("http://127.0.0.1:54321");
    expect(() => getSupabaseConfig({ supabaseUrl: "http://example.supabase.co", anonKey: "k" })).toThrow(/https/);
  });

  it("names every problem, never the values", () => {
    try {
      getSupabaseConfig({ supabaseUrl: "not a url", anonKey: "" });
      throw new Error("expected a ConfigError");
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const problems = (e as ConfigError).problems;
      expect(problems).toEqual([
        "NEXT_PUBLIC_SUPABASE_URL is not a valid URL",
        "Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY)",
      ]);
      expect(problems.join(" ")).not.toContain("not a url");
    }
  });
});

describe("checkConfig", () => {
  it("doesn't need Supabase settings in demo mode", () => {
    expect(checkConfig({ dataSource: "demo" })).toEqual({ ok: true, dataSource: "demo" });
  });

  it("reports missing Supabase settings in Supabase mode", () => {
    const status = checkConfig({});
    expect(status.ok).toBe(false);
    if (!status.ok) expect(status.problems).toContain("NEXT_PUBLIC_SUPABASE_URL is not set");
  });

  it("reports an invalid data source", () => {
    const status = checkConfig({ dataSource: "fake" });
    expect(status).toEqual({ ok: false, dataSource: null, problems: [expect.stringContaining("NEXT_PUBLIC_DATA_SOURCE")] });
  });
});

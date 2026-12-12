import { describe, expect, it } from "vitest";
import { ConfigError, checkConfig, getAppEnvironment, getDataSource, getSupabaseConfig, isDemoMode, type PublicEnv } from "./config";

/** A JWT-shaped key with the given claims (unsigned; the app only reads the claims). */
const jwt = (claims: Record<string, unknown>) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify(claims)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.sig`;

const DEV_REF = "devdevdevdevdevdevde";
const PROD_REF = "prodprodprodprodprod";
const DEV_URL = `https://${DEV_REF}.supabase.co`;
const PROD_URL = `https://${PROD_REF}.supabase.co`;
const PUBLISHABLE = "sb_publishable_example";
const SECRET = "sb_secret_example";

const dev: PublicEnv = { supabaseUrl: DEV_URL, publishableKey: PUBLISHABLE, productionProjectRef: PROD_REF };
const prod: PublicEnv = { supabaseUrl: PROD_URL, publishableKey: PUBLISHABLE, productionProjectRef: PROD_REF, vercelEnv: "production" };

function problemsOf(env: PublicEnv): string[] {
  try {
    getSupabaseConfig(env);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return (e as ConfigError).problems;
  }
  return [];
}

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

  it("rejects anything else without repeating the value", () => {
    expect(() => getDataSource({ dataSource: "sample-xyz" })).toThrow(ConfigError);
    try {
      getDataSource({ dataSource: "sample-xyz" });
    } catch (e) {
      expect((e as ConfigError).message).not.toContain("sample-xyz");
    }
    expect(isDemoMode({ dataSource: "sample-xyz" })).toBe(false);
  });
});

describe("app environment", () => {
  it("is production only on Vercel Production", () => {
    expect(getAppEnvironment({ vercelEnv: "production" })).toBe("production");
    expect(getAppEnvironment({ vercelEnv: "preview" })).toBe("preview");
    expect(getAppEnvironment({ vercelEnv: "staging" })).toBe("preview"); // a custom Vercel environment
    expect(getAppEnvironment({ vercelEnv: "development" })).toBe("development");
    expect(getAppEnvironment({})).toBe("development"); // local, CI, or not on Vercel
  });
});

describe("Supabase keys", () => {
  it("accepts a publishable key, or a legacy anon key", () => {
    expect(getSupabaseConfig(dev)).toEqual({ url: DEV_URL, key: PUBLISHABLE });
    const anon = jwt({ role: "anon", ref: DEV_REF });
    expect(getSupabaseConfig({ ...dev, publishableKey: undefined, anonKey: anon }).key).toBe(anon);
  });

  it("prefers the publishable key and trims a trailing slash", () => {
    const c = getSupabaseConfig({ ...dev, supabaseUrl: `${DEV_URL}/`, anonKey: jwt({ role: "anon" }) });
    expect(c).toEqual({ url: DEV_URL, key: PUBLISHABLE });
  });

  it("refuses a secret key in either variable", () => {
    expect(problemsOf({ ...dev, publishableKey: SECRET })).toEqual([expect.stringContaining("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a secret")]);
    expect(problemsOf({ ...dev, anonKey: SECRET })).toEqual([expect.stringContaining("NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret")]);
  });

  it("refuses a legacy service-role key, even in the anon variable", () => {
    const serviceRole = jwt({ role: "service_role", ref: DEV_REF });
    expect(problemsOf({ ...dev, publishableKey: undefined, anonKey: serviceRole })).toEqual([
      expect.stringContaining("NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret or service-role key"),
    ]);
  });

  it("refuses anything that isn't recognisably a public key", () => {
    expect(problemsOf({ ...dev, publishableKey: "some-random-string" })).toEqual([
      expect.stringContaining("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY isn't a Supabase publishable key"),
    ]);
    expect(problemsOf({ ...dev, publishableKey: jwt({ role: "authenticated" }) }).length).toBe(1);
  });

  it("refuses a legacy key issued for another project", () => {
    expect(problemsOf({ ...dev, publishableKey: undefined, anonKey: jwt({ role: "anon", ref: PROD_REF }) })).toEqual([
      "The Supabase key belongs to a different project than NEXT_PUBLIC_SUPABASE_URL",
    ]);
  });
});

describe("environment isolation", () => {
  it("lets Vercel Production use the production project, and nothing else", () => {
    expect(getSupabaseConfig(prod).url).toBe(PROD_URL);
    expect(problemsOf({ ...prod, supabaseUrl: DEV_URL })).toEqual([
      "This is the production deployment, but NEXT_PUBLIC_SUPABASE_URL isn't the production project",
    ]);
  });

  it("keeps previews off the production project", () => {
    expect(getSupabaseConfig({ ...dev, vercelEnv: "preview" }).url).toBe(DEV_URL);
    expect(problemsOf({ ...prod, vercelEnv: "preview" })).toEqual([
      expect.stringContaining("points at the production project, but this is a preview deployment"),
    ]);
  });

  it("keeps local development and builds outside Vercel off the production project", () => {
    expect(problemsOf({ ...prod, vercelEnv: undefined })).toEqual([
      expect.stringContaining("points at the production project, but this is a development deployment"),
    ]);
    expect(problemsOf({ ...prod, vercelEnv: "development" }).length).toBe(1);
  });

  it("needs the production ref to tell production apart, and checks its format", () => {
    expect(problemsOf({ ...dev, productionProjectRef: undefined })).toEqual([
      expect.stringContaining("Set NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF"),
    ]);
    expect(problemsOf({ ...dev, productionProjectRef: "Not-A-Ref" })).toEqual([
      "NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF isn't a project ref (20 lowercase letters)",
    ]);
  });

  it("allows the local stack in local development only, without the production ref", () => {
    const local = { supabaseUrl: "http://127.0.0.1:54321", publishableKey: PUBLISHABLE };
    expect(getSupabaseConfig(local).url).toBe("http://127.0.0.1:54321");
    expect(problemsOf({ ...local, vercelEnv: "preview" })).toEqual([expect.stringContaining("points at a local stack")]);
    expect(problemsOf({ ...local, vercelEnv: "production" }).length).toBe(1);
  });

  it("refuses URLs it can't attribute to a project, and plain http to a hosted project", () => {
    expect(problemsOf({ ...dev, supabaseUrl: "https://db.example.com" })).toEqual([
      expect.stringContaining("must be a project URL"),
    ]);
    expect(problemsOf({ ...dev, supabaseUrl: `http://${DEV_REF}.supabase.co` })).toEqual([expect.stringContaining("must use https")]);
  });
});

describe("error messages", () => {
  it("name every problem, never the values", () => {
    const secretish = "sb_secret_DO_NOT_PRINT";
    const env: PublicEnv = {
      supabaseUrl: "https://leaky-host.example.com/path",
      publishableKey: secretish,
      anonKey: jwt({ role: "service_role", ref: "zzzzzzzzzzzzzzzzzzzz" }),
      productionProjectRef: "BAD-REF-VALUE",
    };
    const all = problemsOf(env).join(" ");
    expect(problemsOf(env).length).toBe(3);
    for (const value of ["DO_NOT_PRINT", "leaky-host", "zzzzzzzzzzzzzzzzzzzz", "BAD-REF-VALUE", "eyJ"]) {
      expect(all).not.toContain(value);
    }
  });

  it("report a missing URL and key by name", () => {
    expect(problemsOf({ supabaseUrl: "not a url" })).toEqual([
      "Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY)",
      "NEXT_PUBLIC_SUPABASE_URL is not a valid URL",
    ]);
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

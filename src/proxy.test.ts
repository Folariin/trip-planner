import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "./proxy";

const KEYS = ["NEXT_PUBLIC_DATA_SOURCE", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF", "NEXT_PUBLIC_VERCEL_ENV"];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
function setEnv(values: Record<string, string>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, values);
}
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const rewriteOf = (res: Response) => res.headers.get("x-middleware-rewrite");

describe("proxy", () => {
  it("sends every page to /setup when misconfigured", async () => {
    setEnv({});
    const res = await proxy(new NextRequest("http://localhost:3000/trips/lisbon/plan"));
    expect(rewriteOf(res)).toBe("http://localhost:3000/setup");
  });

  it("sends pages of unconnected features to /setup, naming the feature", async () => {
    setEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF: "prodprodprodprodprod" });
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3000/trips/abc/plan")))).toBeNull();
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3000/trips/new")))).toBeNull();
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3000/join/abc")))).toBe("http://localhost:3000/setup?feature=invitations");
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3000/trips/abc/add-cost")))).toBe("http://localhost:3000/setup?feature=expenses");
    expect(rewriteOf(await proxy(new NextRequest("http://localhost:3000/trips/abc/catch-up")))).toBe("http://localhost:3000/setup?feature=catchUp");
  });

  it("lets the home page through in Supabase mode (identity is connected), without signing anyone in", async () => {
    setEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", NEXT_PUBLIC_SUPABASE_PRODUCTION_PROJECT_REF: "prodprodprodprodprod" });
    const res = await proxy(new NextRequest("http://localhost:3000/"));
    expect(rewriteOf(res)).toBeNull();
    expect(res.cookies.getAll().filter((c) => c.name.includes("auth-token"))).toEqual([]);
  });

  it("doesn't rewrite /setup itself", async () => {
    setEnv({});
    const res = await proxy(new NextRequest("http://localhost:3000/setup"));
    expect(rewriteOf(res)).toBeNull();
  });

  it("passes straight through in demo mode, without touching Supabase", async () => {
    setEnv({ NEXT_PUBLIC_DATA_SOURCE: "demo" });
    const res = await proxy(new NextRequest("http://localhost:3000/trips/lisbon/plan"));
    expect(rewriteOf(res)).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});

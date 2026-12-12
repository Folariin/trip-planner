import { describe, expect, it } from "vitest";
import { classifyKey, keyProjectRef, privilegedPublicVariables } from "./keys";

const jwt = (claims: Record<string, unknown>) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify(claims)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.sig`;

describe("classifyKey", () => {
  it("recognises the four Supabase key types", () => {
    expect(classifyKey("sb_publishable_abc")).toBe("publishable");
    expect(classifyKey("sb_secret_abc")).toBe("secret");
    expect(classifyKey(jwt({ role: "anon" }))).toBe("anon");
    expect(classifyKey(jwt({ role: "service_role" }))).toBe("service_role");
  });

  it("calls anything else unknown, including user tokens and garbage", () => {
    expect(classifyKey(jwt({ role: "authenticated" }))).toBe("unknown");
    expect(classifyKey("a.b.c")).toBe("unknown");
    expect(classifyKey("")).toBe("unknown");
  });

  it("reads the project ref from a legacy key", () => {
    expect(keyProjectRef(jwt({ role: "anon", ref: "abcdefghijklmnopqrst" }))).toBe("abcdefghijklmnopqrst");
    expect(keyProjectRef("sb_publishable_abc")).toBeNull();
  });
});

describe("privilegedPublicVariables (the build-time guard)", () => {
  it("names every NEXT_PUBLIC_ variable holding a privileged key, whatever it's called", () => {
    expect(
      privilegedPublicVariables({
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ok",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ role: "service_role" }),
        NEXT_PUBLIC_SOMETHING: "prefix sb_secret_abc",
        SUPABASE_SECRET_KEY: "sb_secret_server_only_is_fine",
      }),
    ).toEqual(["NEXT_PUBLIC_SOMETHING", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]);
  });

  it("passes a normal setup", () => {
    expect(privilegedPublicVariables({ NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ role: "anon" }), NEXT_PUBLIC_DATA_SOURCE: "demo" })).toEqual([]);
  });
});

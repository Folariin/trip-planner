import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DISPLAY_NAME_INPUT_MAX, DISPLAY_NAME_MAX, NAME_TRIM_CHARS, checkDisplayName, trimName } from "./displayName";

const hex = (c: string) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

describe("which characters count as whitespace in a name", () => {
  it("includes everything JavaScript treats as whitespace", () => {
    const missing: string[] = [];
    for (let cp = 0; cp <= 0xffff; cp++) {
      const c = String.fromCharCode(cp);
      if (/^\s$/.test(c) && !NAME_TRIM_CHARS.includes(c)) missing.push(hex(c));
    }
    expect(missing).toEqual([]);
  });

  it("also includes next-line and zero-width spaces", () => {
    for (const c of ["\u0085", "​", "⁠", "﻿"]) expect(NAME_TRIM_CHARS.includes(c)).toBe(true);
  });

  it("matches the database migration character for character", () => {
    const sql = readFileSync("supabase/migrations/20261212020000_profile_writes.sql", "utf8");
    const sets = [...sql.matchAll(/btrim\([a-z_.]+, E'((?:\\u[0-9A-F]{4})+)'\)/g)].map((m) => m[1]);
    const expected = [...NAME_TRIM_CHARS].map((c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`).join("");
    expect(sets.length).toBe(2); // the trigger and the check constraint
    for (const set of sets) expect(set).toBe(expected);
  });
});

describe("checkDisplayName", () => {
  it("refuses a name made only of any one kind of whitespace", () => {
    const accepted = [...NAME_TRIM_CHARS].filter((c) => checkDisplayName(c.repeat(3)).ok).map(hex);
    expect(accepted).toEqual([]);
  });

  it("refuses mixed tabs, newlines and Unicode spaces", () => {
    expect(checkDisplayName("\t\n\r  　​").ok).toBe(false);
  });

  it("trims every kind of whitespace from both ends, and keeps it inside", () => {
    expect(trimName("\t　Ana Lu​\n")).toBe("Ana Lu");
    expect(checkDisplayName("  Kim ")).toEqual({ ok: true, name: "Kim" });
  });

  it("counts characters like the database (code points), after trimming", () => {
    expect(checkDisplayName("x".repeat(DISPLAY_NAME_MAX)).ok).toBe(true);
    expect(checkDisplayName("x".repeat(DISPLAY_NAME_MAX + 1)).ok).toBe(false);
    expect(checkDisplayName("😀".repeat(DISPLAY_NAME_MAX)).ok).toBe(true);
    expect(checkDisplayName("😀".repeat(DISPLAY_NAME_MAX + 1)).ok).toBe(false);
    expect(checkDisplayName(`  ${"é".repeat(DISPLAY_NAME_MAX)}\t`).ok).toBe(true);
  });
});

describe("name fields", () => {
  it("let you type every name the check accepts (maxLength counts UTF-16 units, not characters)", () => {
    const longestValid = `　　${"😀".repeat(DISPLAY_NAME_MAX)}　　`;
    expect(checkDisplayName(longestValid).ok).toBe(true);
    expect(longestValid.length).toBeLessThanOrEqual(DISPLAY_NAME_INPUT_MAX);
  });

  it("use the shared limit and check, not their own", () => {
    for (const file of ["src/components/NameSheet.tsx", "src/app/join/[code]/JoinForm.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("maxLength={DISPLAY_NAME_INPUT_MAX}");
      expect(source).toContain("checkDisplayName(");
      expect(/maxLength=\{\d+\}|\.length > \d+/.test(source)).toBe(false);
    }
  });
});

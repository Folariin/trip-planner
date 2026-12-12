#!/usr/bin/env node
/**
 * Fails if the Supabase CLI version isn't pinned to the same exact version
 * everywhere: package.json, package-lock.json and every workflow's
 * SUPABASE_CLI_VERSION. Upgrading the CLI means changing all of them together,
 * after checking the new version (see docs/ARCHITECTURE.md#supabase-cli-version).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const problems = [];

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const spec = pkg.devDependencies?.supabase;
if (!/^\d+\.\d+\.\d+$/.test(spec ?? "")) problems.push(`package.json: "supabase" must be an exact version, found "${spec}"`);

const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const locked = lock.packages?.["node_modules/supabase"]?.version;
if (locked !== spec) problems.push(`package-lock.json installs supabase ${locked}, package.json pins ${spec}`);

const dir = join(root, ".github", "workflows");
const users = [];
for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
  const text = readFileSync(join(dir, file), "utf8");
  if (!text.includes("supabase/setup-cli")) continue;
  users.push(file);
  const pins = [...text.matchAll(/SUPABASE_CLI_VERSION:\s*["']?([^"'\s]+)["']?/g)].map((m) => m[1]);
  if (pins.length === 0) problems.push(`${file}: uses supabase/setup-cli without a SUPABASE_CLI_VERSION pin`);
  for (const v of pins) if (v !== spec) problems.push(`${file}: SUPABASE_CLI_VERSION is ${v}, package.json pins ${spec}`);
  for (const m of text.matchAll(/^\s*version:\s*(.+?)\s*$/gm)) {
    if (m[1] !== "${{ env.SUPABASE_CLI_VERSION }}") problems.push(`${file}: setup-cli version must be \${{ env.SUPABASE_CLI_VERSION }}, found ${m[1]}`);
  }
}

if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log(`✓ Supabase CLI pinned to ${spec} in package.json, package-lock.json and ${users.join(", ")}`);

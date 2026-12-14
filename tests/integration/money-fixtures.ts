import { execFileSync } from "node:child_process";
import type { Database } from "@/lib/supabase/database.types";
import { localStack, type TestClient } from "./local-stack";

type Functions = Database["public"]["Functions"];
type FixtureOperation = "create_expense" | "record_settlement" | "confirm_settlement";

const operations = {
  create_expense: "create_expense",
  record_settlement: "record_settlement",
  confirm_settlement: "confirm_settlement",
} as const;

function sqlLiteral(value: unknown): string {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("Expected integer fixture cents");
    return String(value);
  }
  const str = typeof value === "string" ? value : JSON.stringify(value);
  if (typeof str !== "string") throw new Error("Invalid money fixture value");
  return "'" + str.replaceAll("'", "''") + "'";
}

/** Seed legacy history as the local database owner without restoring API grants. */
export async function moneyFixture<K extends FixtureOperation>(client: TestClient, operation: K, args: Functions[K]["Args"]) {
  localStack();
  const databaseUrl = process.env.SUPABASE_TEST_DB_URL;
  if (!databaseUrl) throw new Error("Set SUPABASE_TEST_DB_URL from the local CLI DB_URL.");
  const url = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || !["postgresql:", "postgres:"].includes(url.protocol)) {
    throw new Error("Money fixtures require a loopback PostgreSQL URL.");
  }
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("Money fixtures require a local test user.");
  const namedArgs = Object.entries(args).map(([key, value]) => {
    if (!/^p_[a-z_]+$/.test(key)) throw new Error("Invalid fixture argument name");
    return key + " => " + sqlLiteral(value);
  }).join(", ");
  const sql = [
    "set standard_conforming_strings = on;",
    "set request.jwt.claim.sub = " + sqlLiteral(data.user.id) + ";",
    "select to_jsonb(public." + operations[operation] + "(" + namedArgs + "));",
  ].join("\n");
  const output = execFileSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-d", databaseUrl], {
    input: sql, encoding: "utf8", timeout: 15_000,
  }).trim();
  return { data: (output ? JSON.parse(output) : undefined) as Functions[K]["Returns"], error: null };
}

/**
 * The browser's one identity. A single instance per page, so every component shares the same
 * in-flight sign-in (see identity.ts).
 */
import { createClient } from "../supabase/client";
import type { Identity } from "./identity";
import { supabaseIdentity } from "./supabase";

let identity: Identity | null = null;

export function browserIdentity(): Identity {
  identity ??= supabaseIdentity(createClient());
  return identity;
}

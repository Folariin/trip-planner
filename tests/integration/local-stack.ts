/**
 * Connection to the LOCAL Supabase stack for integration tests (`npx supabase start`).
 *
 * These tests create users and data, so they refuse to run against anything but localhost:
 * never the development or production projects. CI sets the variables from
 * `supabase status -o env`; locally, run `npm run test:integration` after `npm run db:start`.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export type TestClient = SupabaseClient<Database>;

export function localStack(): { url: string; key: string } {
  const url = process.env.SUPABASE_TEST_URL;
  const key = process.env.SUPABASE_TEST_KEY;
  if (!url || !key) {
    throw new Error(
      "Set SUPABASE_TEST_URL and SUPABASE_TEST_KEY from `npx supabase status -o env` (API_URL and ANON_KEY) to run integration tests.",
    );
  }
  const { hostname } = new URL(url);
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error("Integration tests only run against the local stack: SUPABASE_TEST_URL must be localhost or 127.0.0.1.");
  }
  return { url, key };
}

/** A client with no session: the `anon` role. */
export function anonymousVisitor(): TestClient {
  const { url, key } = localStack();
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** A client signed in as a brand-new anonymous user: the `authenticated` role. */
export async function newUser(displayName?: string): Promise<{ client: TestClient; id: string }> {
  const client = anonymousVisitor();
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.user) throw new Error(`Anonymous sign-in failed: ${error?.message}`);
  if (displayName) {
    const { error: profileError } = await client.from("profiles").insert({ id: data.user.id, display_name: displayName });
    if (profileError) throw new Error(`Creating the profile failed: ${profileError.message}`);
  }
  return { client, id: data.user.id };
}

/** Fixture-only writer on the disposable localhost stack. App clients still use the publishable key. */
export async function seedSettlement(tripId: string, from: string, to: string, cents: number, confirmed: boolean) {
  const { url } = localStack();
  const key = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Set SUPABASE_TEST_SERVICE_ROLE_KEY from the local CLI SERVICE_ROLE_KEY.");
  const fixture = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await fixture.from("settlements").insert({
    trip_id: tripId, from_user: from, to_user: to, amount_cents: cents, created_by: from,
    confirmed_at: confirmed ? new Date().toISOString() : null,
  });
  if (error) throw new Error("Seeding local settlement history failed: " + error.message);
}


/** Call deployed membership API with the target's currently rendered revision. */
export async function changeMembership(client: TestClient, tripId: string, userId?: string, role?: "organizer" | "member") {
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) throw new Error(authError?.message ?? "Missing membership test user");
  const { data: member, error } = await client.from("trip_members").select("revision")
    .eq("trip_id", tripId).eq("user_id", userId ?? auth.user.id).single();
  if (error || !member) throw new Error(error?.message ?? "Missing membership test revision");
  return client.rpc("write_trip_membership", {
    p_trip_id: tripId, p_actor_id: auth.user.id, p_request_id: crypto.randomUUID(), p_revision: member.revision,
    p_target_user: userId, p_role: role,
  });
}

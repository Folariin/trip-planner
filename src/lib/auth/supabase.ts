/**
 * Identity and the current user, wired to a real Supabase client. Works with the browser client
 * (src/lib/supabase/client.ts), the server client, or any @supabase/ssr client in tests.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "../api/types";
import type { Database } from "../supabase/database.types";
import { AuthUnavailableError, meansSignedOut } from "./errors";
import { browserLock, createIdentity, type Identity, type Lock } from "./identity";

type Client = SupabaseClient<Database>;

export function supabaseIdentity(client: Client, lock: Lock = browserLock): Identity {
  return createIdentity(
    {
      getSession: () => client.auth.getSession(),
      signInAnonymously: () => client.auth.signInAnonymously(),
    },
    {
      insert: (id, displayName) => client.from("profiles").insert({ id, display_name: displayName }),
      update: (id, displayName) => client.from("profiles").update({ display_name: displayName }).eq("id", id),
    },
    lock,
  );
}

/**
 * Who's signed in, from the session cookies: null for a visitor (no session, or one Auth no
 * longer accepts) and for an account that hasn't saved a name yet. Throws AuthUnavailableError
 * when Auth can't be reached, rather than treating an outage as signed out.
 */
export async function readCurrentUser(client: Client): Promise<CurrentUser | null> {
  let result: Awaited<ReturnType<Client["auth"]["getClaims"]>>;
  try {
    result = await client.auth.getClaims();
  } catch {
    throw new AuthUnavailableError(); // e.g. the signing keys couldn't be fetched
  }
  const { data, error } = result;
  if (error) {
    if (meansSignedOut(error)) return null;
    throw new AuthUnavailableError();
  }
  if (!data) return null;

  const { sub, email, is_anonymous } = data.claims;
  const profile = await client.from("profiles").select("display_name").eq("id", sub).maybeSingle();
  if (profile.error) throw new AuthUnavailableError();
  if (!profile.data) return null;

  return { id: sub, displayName: profile.data.display_name, hasEmail: !!email && is_anonymous !== true };
}

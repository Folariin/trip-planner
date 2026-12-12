/**
 * Identity and the current user, wired to a real Supabase client. Works with the browser client
 * (src/lib/supabase/client.ts), the server client, or any @supabase/ssr client in tests.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "../api/types";
import type { Database } from "../supabase/database.types";
import { AuthUnavailableError, sessionIsInvalid } from "./errors";
import { createIdentity, type Identity } from "./identity";
import { browserLock, type Lock } from "./locks";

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
 * Who's signed in, from the session cookies: null for a visitor (no session, or one that's
 * definitely invalid) and for an account that hasn't saved a name yet. Throws AuthUnavailableError
 * for anything else (Auth unreachable, rate limiting, an error it doesn't recognise), rather than
 * treating it as signed out.
 *
 * Revocation: getClaims() checks the access token. With asymmetric signing keys it verifies the
 * token locally and does NOT ask Auth whether the session was revoked; with legacy symmetric keys
 * it asks Auth (getUser). So after a sign-out elsewhere, or a session deleted on the server, this
 * may keep returning the user until the access token expires (the project's JWT expiry, 1 hour by
 * default) and the refresh is refused. The database (PostgREST) also accepts an unexpired token.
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
    if (sessionIsInvalid(error)) return null;
    throw new AuthUnavailableError();
  }
  if (!data) return null;

  const { sub, email, is_anonymous } = data.claims;
  const profile = await client.from("profiles").select("display_name").eq("id", sub).maybeSingle();
  if (profile.error) throw new AuthUnavailableError();
  if (!profile.data) return null;

  return { id: sub, displayName: profile.data.display_name, hasEmail: !!email && is_anonymous !== true };
}

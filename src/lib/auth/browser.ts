/**
 * The browser's one identity. A single instance per page, so every component shares the same
 * in-flight sign-in (see identity.ts).
 */
import { createClient } from "../supabase/client";
import { sessionIsInvalid } from "./errors";
import { SIGN_IN_LOCK, type Identity } from "./identity";
import { browserLock } from "./locks";
import { supabaseIdentity } from "./supabase";

let identity: Identity | null = null;

export function browserIdentity(): Identity {
  identity ??= supabaseIdentity(createClient());
  return identity;
}

/** Discard only the deleted account, after the user confirms they want to forget it. */
export async function forgetDeletedBrowserSession(userId: string): Promise<boolean> {
  return browserLock(SIGN_IN_LOCK, async () => {
    const { auth } = createClient();
    const current = await auth.getSession();
    if (current.error) return sessionIsInvalid(current.error);
    if (current.data.session?.user.id !== userId) return true;

    await auth.signOut({ scope: "local" });
    // Supabase removes the local session even if server-side revocation fails.
    const remaining = await auth.getSession();
    return remaining.error
      ? sessionIsInvalid(remaining.error)
      : remaining.data.session?.user.id !== userId;
  });
}

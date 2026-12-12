/**
 * Who you are on this device: an anonymous Supabase account plus a profile with your name.
 *
 * Nobody is signed in by visiting. An account is created only at the first intentional action
 * (saving your name now; creating or joining a trip later), via ensureSignedIn().
 *
 * One account per device, even when actions overlap:
 * - an existing session is always reused (it lives in cookies, shared by every tab)
 * - concurrent calls in this tab share one in-flight sign-in
 * - across tabs, a Web Lock makes the second tab wait and then find the first tab's session
 * - if Auth can't be reached, it fails instead of signing in again
 *
 * Dependency-free (the Supabase client is passed in) so the same logic is unit-tested with
 * fakes and integration-tested against the local stack.
 */
import type { ApiError, CurrentUser, Result } from "../api/types";
import { checkDisplayName } from "../displayName";
import { isTemporary, signInFailure } from "./errors";

export interface AuthUser {
  id: string;
  email?: string | null;
  is_anonymous?: boolean;
}

/** The parts of supabase.auth this needs. */
export interface IdentityAuth {
  getSession(): Promise<{ data: { session: { user: AuthUser } | null }; error: unknown }>;
  signInAnonymously(): Promise<{ data: { user: AuthUser | null }; error: unknown }>;
}

/** Writes to public.profiles. Errors carry the Postgres code (23505 duplicate, 23514 check, …). */
export interface ProfileWrites {
  insert(id: string, displayName: string): PromiseLike<{ error: { code?: string } | null }>;
  update(id: string, displayName: string): PromiseLike<{ error: { code?: string } | null }>;
}

export type Lock = <T>(name: string, task: () => Promise<T>) => Promise<T>;

/** A Web Lock shared by every tab of this site, where the browser has them; otherwise none. */
export const browserLock: Lock = (name, task) => {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  return locks ? (locks.request(name, task) as Promise<Awaited<ReturnType<typeof task>>>) : task();
};

const LOCK_NAME = "trip-planner:sign-in";

export interface Identity {
  /** The signed-in user, signing in anonymously first if there's no session. Never throws. */
  ensureSignedIn(): Promise<Result<{ user: AuthUser; isNew: boolean }>>;
  /** Signs in if needed, then creates or renames your profile. Never throws. */
  saveDisplayName(raw: string): Promise<Result<CurrentUser>>;
}

const fail = <T>(error: ApiError): Result<T> => ({ ok: false, error });

export function createIdentity(auth: IdentityAuth, profiles: ProfileWrites, lock: Lock = browserLock): Identity {
  let inflight: Promise<Result<{ user: AuthUser; isNew: boolean }>> | null = null;

  async function signIn(): Promise<Result<{ user: AuthUser; isNew: boolean }>> {
    try {
      return await lock(LOCK_NAME, async () => {
        const existing = await auth.getSession();
        if (existing.data.session) return { ok: true, data: { user: existing.data.session.user, isNew: false } };
        // A session that couldn't be checked (network, Auth down) may still be valid: don't
        // replace it with a new account. A session Auth rejected is gone, so carry on.
        if (existing.error && isTemporary(existing.error)) return fail(signInFailure(existing.error));

        const created = await auth.signInAnonymously();
        if (created.error || !created.data.user) return fail(signInFailure(created.error));
        return { ok: true, data: { user: created.data.user, isNew: true } };
      });
    } catch (e) {
      return fail(signInFailure(e));
    }
  }

  function ensureSignedIn() {
    inflight ??= signIn().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  async function saveDisplayName(raw: string): Promise<Result<CurrentUser>> {
    const checked = checkDisplayName(raw);
    if (!checked.ok) return fail({ code: "invalid", message: checked.message });

    const signedIn = await ensureSignedIn();
    if (!signedIn.ok) return signedIn;
    const { user } = signedIn.data;

    try {
      // Insert first; if the profile exists (a rename, or a save that raced this one), update it.
      let { error } = await profiles.insert(user.id, checked.name);
      if (error?.code === "23505") ({ error } = await profiles.update(user.id, checked.name));
      if (error?.code === "23514") return fail({ code: "invalid", message: "That name can’t be used. Try another." });
      if (error) return fail({ code: "unavailable", message: "We couldn’t save your name. Please try again." });
    } catch {
      return fail({ code: "unavailable", message: "We couldn’t save your name. Check your connection and try again." });
    }

    return { ok: true, data: { id: user.id, displayName: checked.name, hasEmail: !!user.email && user.is_anonymous !== true } };
  }

  return { ensureSignedIn, saveDisplayName };
}

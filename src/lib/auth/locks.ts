/**
 * Locks that keep two tabs from signing in at the same moment (see identity.ts).
 *
 * In order of preference:
 * 1. Web Locks (`navigator.locks`): a real cross-tab mutex. Every current browser has it, but only
 *    in a secure context (HTTPS, or http://localhost). The deployed app is always HTTPS.
 * 2. A lease in localStorage, which every tab of the site shares. Best effort: it works by writing
 *    a claim and reading it back after a pause. Two tabs could only both win if one stalled between
 *    reading the slot and writing it, which are back-to-back synchronous calls. A claim expires,
 *    so a closed tab can't block sign-in for long. Used when Web Locks isn't available (an old
 *    browser, or the app served over plain http on a LAN address during development).
 * 3. No cross-tab lock, when neither exists (storage blocked by privacy settings). Calls in one tab
 *    are still deduplicated (identity.ts), so only two tabs acting within the same moment could
 *    each make an account. The second account is left unused: the tabs share cookies, so both end
 *    up with one session.
 */
export type Lock = <T>(name: string, task: () => Promise<T>) => Promise<T>;
export type LockKind = "web-locks" | "storage-lease" | "none";

export const noLock: Lock = (_name, task) => task();

type LeaseStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface LeaseOptions {
  /** How long a claim lasts if its tab never releases it. */
  ttlMs?: number;
  /** Pause between writing a claim and reading it back. */
  settleMs?: number;
  /** How often to look again while another tab holds the lease. */
  pollMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const randomId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** A cross-tab lease in shared storage. See the module comment for its guarantees. */
export function leaseLock(storage: LeaseStorage, { ttlMs = 10_000, settleMs = 50, pollMs = 100 }: LeaseOptions = {}): Lock {
  return async (name, task) => {
    const key = `lock:${name}`;
    const me = randomId();
    const giveUpAt = Date.now() + 2 * ttlMs;

    const holder = (): { owner: string; expires: number } | null => {
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? "null");
        return parsed && typeof parsed.owner === "string" && typeof parsed.expires === "number" ? parsed : null;
      } catch {
        return null;
      }
    };

    let held = false;
    while (!held && Date.now() < giveUpAt) {
      const current = holder();
      if (current && current.owner !== me && current.expires > Date.now()) {
        await sleep(pollMs); // another tab is signing in; wait for it
        continue;
      }
      storage.setItem(key, JSON.stringify({ owner: me, expires: Date.now() + ttlMs }));
      await sleep(settleMs);
      held = holder()?.owner === me; // lost the race? loop and wait for the winner
    }
    // If the lease could never be taken (storage misbehaving), go ahead rather than block sign-in.

    try {
      return await task();
    } finally {
      if (holder()?.owner === me) storage.removeItem(key);
    }
  };
}

interface LockEnvironment {
  locks?: { request: (name: string, task: () => Promise<unknown>) => Promise<unknown> };
  storage?: LeaseStorage;
}

/** The best lock this environment offers. */
export function chooseLock(env: LockEnvironment): { kind: LockKind; lock: Lock } {
  if (env.locks) {
    const locks = env.locks;
    return { kind: "web-locks", lock: (name, task) => locks.request(name, task) as Promise<Awaited<ReturnType<typeof task>>> };
  }
  if (env.storage) return { kind: "storage-lease", lock: leaseLock(env.storage) };
  return { kind: "none", lock: noLock };
}

/** What this browser has. localStorage can throw when it's blocked, so that's checked carefully. */
export function browserLockEnvironment(): LockEnvironment {
  if (typeof window === "undefined") return {};
  const nav = navigator as Navigator & { locks?: LockEnvironment["locks"] };
  let storage: LeaseStorage | undefined;
  try {
    const probe = "lock:probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }
  return { locks: nav.locks, storage };
}

/** The lock the browser identity uses: chosen once, on first use. */
let chosen: Lock | null = null;
export const browserLock: Lock = (name, task) => {
  chosen ??= chooseLock(browserLockEnvironment()).lock;
  return chosen(name, task);
};

/*
 * The cross-tab locks, simulated: "tabs" are lockers sharing one fake storage in one process.
 * This checks the lease logic. It isn't a real browser test.
 */
import { describe, expect, it } from "vitest";
import { chooseLock, leaseLock, noLock } from "./locks";

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fast = { settleMs: 5, pollMs: 5, ttlMs: 2_000 };

describe("the storage lease (fallback when Web Locks is unavailable)", () => {
  it("lets one simulated tab in at a time", async () => {
    const storage = fakeStorage();
    const tabs = [leaseLock(storage, fast), leaseLock(storage, fast), leaseLock(storage, fast)];
    let inside = 0;
    let most = 0;
    await Promise.all(
      tabs.map((lock) =>
        lock("sign-in", async () => {
          inside++;
          most = Math.max(most, inside);
          await sleep(20);
          inside--;
        }),
      ),
    );
    expect(most).toBe(1);
    expect(storage.data.size).toBe(0); // released
  });

  it("makes the second tab find the first tab's result", async () => {
    const storage = fakeStorage();
    let session: string | null = null;
    let signIns = 0;
    const signIn = async () => {
      if (session) return session;
      await sleep(15);
      signIns++;
      session = `user-${signIns}`;
      return session;
    };
    const [a, b] = await Promise.all([leaseLock(storage, fast)("sign-in", signIn), leaseLock(storage, fast)("sign-in", signIn)]);
    expect(signIns).toBe(1);
    expect(a).toBe(b);
  });

  it("takes over a lease a closed tab never released, once it expires", async () => {
    const storage = fakeStorage();
    storage.setItem("lock:sign-in", JSON.stringify({ owner: "closed-tab", expires: Date.now() + 30 }));
    const started = Date.now();
    expect(await leaseLock(storage, fast)("sign-in", async () => "ran")).toBe("ran");
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
  });

  it("releases the lease when the task fails", async () => {
    const storage = fakeStorage();
    await expect(leaseLock(storage, fast)("sign-in", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(storage.data.size).toBe(0);
  });

  it("ignores a corrupt lease instead of waiting on it", async () => {
    const storage = fakeStorage();
    storage.setItem("lock:sign-in", "{not json");
    expect(await leaseLock(storage, fast)("sign-in", async () => "ran")).toBe("ran");
  });
});

describe("choosing a lock", () => {
  it("prefers Web Locks, then the storage lease, then none", async () => {
    const webLocks = { request: async (_name: string, task: () => Promise<unknown>) => task() };
    expect(chooseLock({ locks: webLocks, storage: fakeStorage() }).kind).toBe("web-locks");
    expect(chooseLock({ storage: fakeStorage() }).kind).toBe("storage-lease");
    expect(chooseLock({}).kind).toBe("none");
    expect(await chooseLock({}).lock("x", async () => 1)).toBe(1);
    expect(await noLock("x", async () => 2)).toBe(2);
  });

  it("runs the task through Web Locks when they exist", async () => {
    const names: string[] = [];
    const webLocks = {
      request: async (name: string, task: () => Promise<unknown>) => {
        names.push(name);
        return task();
      },
    };
    expect(await chooseLock({ locks: webLocks }).lock("trip-planner:sign-in", async () => "ok")).toBe("ok");
    expect(names).toEqual(["trip-planner:sign-in"]);
  });
});

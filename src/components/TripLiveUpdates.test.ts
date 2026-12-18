import * as React from "react";
import { expect, it, vi } from "vitest";
import { TripLiveUpdates } from "./TripLiveUpdates";

const mocks = vi.hoisted(() => ({
  setConnection: vi.fn(),
  useEffect: vi.fn(),
  client: vi.fn(),
}));

vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof React>(),
  useState: (initial: string) => [initial, mocks.setConnection],
  useEffect: mocks.useEffect,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: mocks.client }));

it("waits for a new ready subscription after going offline, even if the old socket never reports an error", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("React", React);
  const windowEvents = new EventTarget();
  const network = { onLine: true };
  const reload = vi.fn();
  vi.stubGlobal("window", Object.assign(windowEvents, { location: { reload } }));
  vi.stubGlobal("navigator", network);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));

  const callbacks: Array<(status: string) => void> = [];
  const events: Array<(event: { new: Record<string, string> }) => void> = [];
  const channel = vi.fn(() => {
    const socket = {
      on: (_type: string, _filter: unknown, handler: (event: { new: Record<string, string> }) => void) => {
        events.push(handler);
        return socket;
      },
      subscribe: (callback: (status: string) => void) => callbacks.push(callback),
    };
    return socket;
  });
  let finishRemoval: (value: string) => void = () => {};
  const removeChannel = vi.fn()
    .mockImplementationOnce(() => new Promise<string>((resolve) => { finishRemoval = resolve; }))
    .mockResolvedValue("ok");
  const unsubscribe = vi.fn();
  mocks.client.mockReturnValue({
    channel, removeChannel,
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({
      maybeSingle: () => Promise.resolve({ data: { status: "left" }, error: null }),
    }) }) }) }),
    auth: {
      onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
        callback("INITIAL_SESSION", { user: { id: "viewer" } });
        return { data: { subscription: { unsubscribe } } };
      },
    },
  });

  TripLiveUpdates({ tripId: "trip", expectedUser: "viewer", enabled: true, children: null });
  const cleanup = mocks.useEffect.mock.calls[0][0]();
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(channel).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      config: { postgres_changes_options: { wait: true } },
    });
    callbacks[0]("SUBSCRIBED");
    expect(mocks.setConnection).toHaveBeenLastCalledWith("live");

    network.onLine = false;
    windowEvents.dispatchEvent(new Event("offline"));
    expect(removeChannel).toHaveBeenCalledTimes(1);
    expect(mocks.setConnection).toHaveBeenLastCalledWith("reconnecting");

    network.onLine = true;
    windowEvents.dispatchEvent(new Event("online"));
    callbacks[0]("SUBSCRIBED");
    expect(channel).toHaveBeenCalledTimes(1);
    expect(mocks.setConnection).toHaveBeenLastCalledWith("reconnecting");

    finishRemoval("ok");
    await vi.advanceTimersByTimeAsync(0);
    expect(channel).toHaveBeenCalledTimes(2);
    callbacks[0]("SUBSCRIBED");
    expect(mocks.setConnection).toHaveBeenLastCalledWith("reconnecting");
    callbacks[1]("SUBSCRIBED");
    expect(mocks.setConnection).toHaveBeenLastCalledWith("live");
    const signal = events.at(-1)!;
    signal({ new: { user_id: "someone else", trip_id: "trip", kind: "access" } });
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    signal({ new: { user_id: "viewer", trip_id: "trip", kind: "access" } });
    await Promise.resolve();
    expect(reload).toHaveBeenCalledOnce();
  } finally {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

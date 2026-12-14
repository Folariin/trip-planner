import { afterEach, expect, it, vi } from "vitest";
import { createLiveRefresh } from "./live-refresh";

afterEach(() => vi.useRealTimers());

it("coalesces bursts and does not indefinitely postpone a refresh", () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const live = createLiveRefresh(refresh, () => true);
  live.request();
  vi.advanceTimersByTime(200);
  live.request();
  vi.advanceTimersByTime(50);
  expect(refresh).toHaveBeenCalledTimes(1);
  live.request();
  vi.advanceTimersByTime(250);
  expect(refresh).toHaveBeenCalledTimes(2);
  live.dispose();
});

it("does not refresh hidden tabs or after disposal", () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  let visible = false;
  const live = createLiveRefresh(refresh, () => visible);
  live.request();
  vi.advanceTimersByTime(250);
  expect(refresh).not.toHaveBeenCalled();
  visible = true;
  live.request();
  visible = false;
  vi.advanceTimersByTime(250);
  expect(refresh).not.toHaveBeenCalled();
  visible = true;
  live.request();
  live.dispose();
  live.request();
  vi.advanceTimersByTime(250);
  expect(refresh).not.toHaveBeenCalled();
});

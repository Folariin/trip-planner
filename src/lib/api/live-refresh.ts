/** Coalesce bursts without postponing indefinitely under continuous traffic. */
export function createLiveRefresh(
  refresh: () => void,
  visible: () => boolean,
  delay = 250,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  function request() {
    if (disposed || timer !== undefined || !visible()) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!disposed && visible()) refresh();
    }, delay);
  }
  function dispose() {
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  return { request, dispose };
}

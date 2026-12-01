// One request at a time; slow requests never build a queue of refreshes.
export function createRealtimePolling({
  read, onData = () => {}, onError = () => {}, interval = 500,
  hiddenInterval = 5000, timeout = 5000,
  documentTarget = globalThis.document, windowTarget = globalThis.window,
  setTimer = setTimeout, clearTimer = clearTimeout, clock = () => performance.now(),
}) {
  let timer = null, controller = null, busy = false, disposed = false;
  let refreshPending = false, failures = 0;
  function schedule(delay) {
    if (disposed) return;
    clearTimer(timer);
    timer = setTimer(() => { timer = null; void tick(); }, delay);
  }
  async function tick() {
    if (disposed || busy) return;
    busy = true;
    const started = clock(), local = new AbortController();
    controller = local;
    const deadline = setTimer(() => local.abort(), timeout);
    try {
      const value = await read(local.signal);
      if (!disposed) { onData(value); failures = 0; }
    } catch (error) {
      if (!disposed) { failures++; onError(error); }
    } finally {
      clearTimer(deadline);
      controller = null; busy = false;
      if (!disposed) {
        const cadence = documentTarget?.hidden ? hiddenInterval : interval;
        const delay = failures ? Math.max(cadence, Math.min(5000, interval * 2 ** Math.min(failures, 4))) : cadence;
        const immediate = refreshPending && !documentTarget?.hidden;
        refreshPending = false;
        schedule(immediate ? 0 : Math.max(50, delay - (clock() - started)));
      }
    }
  }
  function refresh() {
    if (disposed) return;
    if (busy) refreshPending = true;
    else schedule(0);
  }
  function visibilityChanged() {
    if (!documentTarget?.hidden) refresh();
    else if (!busy) schedule(hiddenInterval);
  }
  function pageHidden(event) { if (!event.persisted) dispose(); }
  function dispose() {
    disposed = true;
    clearTimer(timer); controller?.abort();
    documentTarget?.removeEventListener('visibilitychange', visibilityChanged);
    windowTarget?.removeEventListener('focus', refresh);
    windowTarget?.removeEventListener('pageshow', refresh);
    windowTarget?.removeEventListener('pagehide', pageHidden);
  }
  documentTarget?.addEventListener('visibilitychange', visibilityChanged);
  windowTarget?.addEventListener('focus', refresh);
  windowTarget?.addEventListener('pageshow', refresh);
  windowTarget?.addEventListener('pagehide', pageHidden);
  schedule(interval);
  return { refresh, dispose };
}

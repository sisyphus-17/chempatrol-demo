import { createRealtimePolling } from './realtime-polling.js';

export function createHistorySync({ readPage, onChange, windowTarget = window }) {
  const rows = new Map();
  let epoch = '', cursor = 0, count = 0, loaded = false, error = '';
  let earliest = Infinity, pending = null, poller = null;
  const onHistoryPage = () => /^#\/(?:monitor\/(?:history|analysis)|data)(?:[/?]|$)/.test(windowTarget.location.hash);

  async function readPages(signal) {
    let changed = !loaded || Boolean(error);
    let page;
    for (;;) {
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
      page = await readPage(cursor, requestSignal);
      signal.throwIfAborted();
      if (epoch && page.epoch !== epoch) {
        rows.clear();
        cursor = 0;
        count = 0;
        earliest = Infinity;
        loaded = false;
        changed = true;
        epoch = page.epoch;
        continue;
      }
      if (page.more && page.cursor <= cursor) throw Error('历史归档游标未前进');
      epoch = page.epoch;
      changed ||= page.records.length > 0 || page.count !== count;
      for (const row of page.records) {
        rows.set(row.id, row);
        earliest = Math.min(earliest, row.storedAt);
      }
      cursor = page.cursor;
      count = page.count;
      while (rows.size > page.limit) rows.delete(rows.keys().next().value);
      if (!page.more) break;
    }
    if (earliest < page.cutoff) {
      earliest = Infinity;
      for (const [id, row] of rows) {
        if (row.storedAt < page.cutoff) {
          rows.delete(id);
          changed = true;
        } else {
          earliest = Math.min(earliest, row.storedAt);
        }
      }
    }
    loaded = true;
    error = '';
    if (changed) onChange();
  }

  function sync(routeOwned) {
    if (pending) return pending.promise;
    const controller = new AbortController();
    const job = { controller, routeOwned };
    pending = job;
    job.promise = readPages(controller.signal).catch(cause => {
      if (!controller.signal.aborted) {
        error = '历史数据未同步：' + cause.message;
        onChange();
      }
      throw cause;
    }).finally(() => {
      if (pending === job) pending = null;
    });
    return job.promise;
  }

  function stopPolling() {
    poller?.dispose();
    poller = null;
    if (pending?.routeOwned) {
      pending.controller.abort();
      pending = null;
    }
  }

  function routeChanged() {
    if (!onHistoryPage()) return stopPolling();
    if (poller) return;
    poller = createRealtimePolling({ read: () => sync(true), interval: 2500, hiddenInterval: 15000 });
    void sync(true).catch(() => {});
  }

  windowTarget.addEventListener('hashchange', routeChanged);
  windowTarget.addEventListener('pagehide', stopPolling);
  windowTarget.addEventListener('pageshow', routeChanged);
  routeChanged();
  return {
    rows,
    status: () => ({ loaded, count, error }),
    ready: () => loaded ? Promise.resolve() : sync(onHistoryPage()).catch(() => {}),
    async flush() {
      // An import may have completed after the current page request began.
      if (pending) await pending.promise.catch(() => {});
      return sync(false);
    },
    dispose() {
      stopPolling();
      pending?.controller.abort();
      windowTarget.removeEventListener('hashchange', routeChanged);
      windowTarget.removeEventListener('pagehide', stopPolling);
      windowTarget.removeEventListener('pageshow', routeChanged);
    },
  };
}

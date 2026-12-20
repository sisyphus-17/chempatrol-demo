// Incremental state synchronization helper for /api/state delta & unchanged short-circuiting.

export function computeLatestHistoryAt(histories) {
  if (!histories || typeof histories !== 'object') return 0;
  let max = 0;
  for (const list of Object.values(histories)) {
    if (Array.isArray(list) && list.length > 0) {
      const last = list[list.length - 1];
      const at = Number(last?.at);
      if (Number.isFinite(at) && at > max) max = at;
    }
  }
  return max;
}

export function buildStateUrl(business, collector) {
  const params = new URLSearchParams();
  if (business && Number.isFinite(business.revision)) {
    params.set('revision', String(business.revision));
  }
  if (collector && collector.epoch) {
    params.set('epoch', String(collector.epoch));
  }
  if (collector?.histories && Number.isFinite(collector.snapshotId)) {
    params.set('snapshotId', String(collector.snapshotId));
  }
  params.set('historyMode', 'patch');
  return '/api/state?' + params.toString();
}

export async function readStateUpdate(request, business, getCollector, signal) {
  const base = getCollector();
  const update = await request(buildStateUrl(business, base), signal);
  // A collector command may have changed even the epoch while the read was in flight.
  if (update.collector && getCollector() !== base) return { ...update, collector: undefined };
  return update;
}

export function mergeCollectorUpdate(prev, next, maxPerTag = 180) {
  if (!next) return { collector: prev, changed: false, latestHistoryAt: computeLatestHistoryAt(prev?.histories) };
  if (prev && next.epoch === prev.epoch && next.snapshotId < prev.snapshotId) {
    return { collector: prev, changed: false, latestHistoryAt: computeLatestHistoryAt(prev?.histories) };
  }
  if (next.historyMode === 'patch') {
    if (!prev?.histories || prev.epoch !== next.epoch || prev.snapshotId !== next.baseSnapshotId) {
      return { collector: prev, changed: false, latestHistoryAt: computeLatestHistoryAt(prev?.histories) };
    }
    const histories = { ...prev.histories };
    for (const [tag, change] of Object.entries(next.historyPatch)) {
      if (change === null) {
        delete histories[tag];
      } else {
        const retained = change.keep ? histories[tag].slice(-change.keep) : [];
        histories[tag] = retained.concat(change.append);
      }
    }
    const { historyPatch, baseSnapshotId, ...collector } = next;
    collector.histories = histories;
    return { collector, changed: true, latestHistoryAt: computeLatestHistoryAt(histories) };
  }
  if (next.historyMode === 'delta' && prev && prev.epoch === next.epoch && prev.histories && typeof prev.histories === 'object') {
    const mergedHistories = { ...prev.histories };
    const delta = next.historyDelta;
    if (delta && typeof delta === 'object') {
      for (const [tag, incoming] of Object.entries(delta)) {
        if (!Array.isArray(incoming) || incoming.length === 0) continue;
        const existing = Array.isArray(mergedHistories[tag]) ? mergedHistories[tag] : [];
        const lastAt = existing.length > 0 ? Number(existing[existing.length - 1]?.at ?? -Infinity) : -Infinity;
        const appended = incoming.filter(pt => Number(pt?.at) > lastAt);
        if (appended.length > 0) {
          const combined = existing.length + appended.length > maxPerTag
            ? existing.concat(appended).slice(-maxPerTag)
            : existing.concat(appended);
          mergedHistories[tag] = combined;
        }
      }
    }
    const merged = { ...next, histories: mergedHistories };
    delete merged.historyDelta;
    const latest = Number.isFinite(next.historyLatestAt)
      ? Math.max(next.historyLatestAt, computeLatestHistoryAt(mergedHistories))
      : computeLatestHistoryAt(mergedHistories);
    return { collector: merged, changed: true, latestHistoryAt: latest };
  }
  const latest = Number.isFinite(next.historyLatestAt)
    ? Math.max(next.historyLatestAt, computeLatestHistoryAt(next.histories))
    : computeLatestHistoryAt(next.histories);
  return { collector: next, changed: true, latestHistoryAt: latest };
}

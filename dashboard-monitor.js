const sourceNames = { simulated: '模拟', http: 'HTTP', websocket: 'WebSocket', snapshot: '快照' };
const stateNames = { connected: '已连接', connecting: '连接中', retrying: '重连中', error: '采集异常' };
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const readingFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

export function renderMonitorSummary(registry, collector) {
  const state = collector.view();
  const set = (id, text) => { document.getElementById(id).textContent = text; };
  const source = document.getElementById('dashboard-monitor-source');
  const live = state.running && state.status === 'connected';
  const status = state.running ? stateNames[state.status] ?? '等待数据' : '已停止';
  source.textContent = (sourceNames[state.config.mode] ?? '采集') + ' · ' + status;
  source.dataset.connected = String(live);
  set('dashboard-sensor-fresh', state.fresh ?? '—');
  set('dashboard-sensor-abnormal', state.abnormal ?? '—');
  set('dashboard-sensor-total', '/ ' + registry.length);
  const unavailable = Math.max(0, registry.length - (state.fresh ?? 0));
  const missing = document.getElementById('dashboard-sensor-unavailable');
  missing.textContent = String(unavailable);
  missing.title = '未就绪测点中，已过期 ' + (state.expired ?? 0) + ' 个';
  set('dashboard-monitor-updated', Number.isFinite(state.lastSuccess) ? clock.format(state.lastSuccess) : '—');
  set('dashboard-monitor-interval', Number.isFinite(state.config.interval) ? state.config.interval / 1000 + ' 秒/次' : '—');

  let selected;
  if (live && state.abnormal > 0) {
    for (const { tag } of registry) {
      const point = collector.point(tag);
      if (!point?.usable || !Number.isFinite(point.sample?.value)) continue;
      if (point.tone === 'danger') {
        selected = point;
        break;
      }
      if (point.tone === 'warning') selected ??= point;
    }
  }
  const detail = document.getElementById('dashboard-monitor-highlight');
  const link = detail.querySelector('a');
  const text = detail.querySelector('span');
  link.hidden = !selected;
  text.hidden = Boolean(selected);
  text.textContent = live ? '当前无越限测点' : '等待有效采集';
  if (selected) {
    const { tag, name, unit } = selected.definition;
    link.href = '#/monitor/analysis/' + encodeURIComponent(tag);
    link.textContent = '优先关注 ' + tag + ' · ' + readingFormat.format(selected.sample.value) + (unit ? ' ' + unit : '') + ' ↗';
    link.title = name + ' · ' + selected.label;
    link.dataset.tone = selected.tone;
  }
}

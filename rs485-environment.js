import { STALE_AFTER, sensorState, rememberSample, sparklinePath } from './rs485-sensor-state.js';

// Separate physical measurements from the existing simulated process tags.
let sample = null, nextRead = 0, inFlight = false, consecutiveFailures = 0;
let feedMessage = '等待采集';

function sourceMessage(now = Date.now()) {
  if (!sample) return feedMessage;
  const age = now - sample.collectedAt;
  return age < -1000 || age > STALE_AFTER ? '数据已过期' : '';
}

function readingState(kind, message = sourceMessage()) {
  if (message) return { online: false, label: message };
  return sensorState(sample[kind], kind);
}

const histories = { temperature: [], humidity: [], smoke: [], alcohol: [] };
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const time = at => Number.isFinite(at) ? clock.format(at) : '—';
const setText = (host, selector, text) => {
  const node = host.querySelector(selector);
  if (node && node.textContent !== text) node.textContent = text;
};

function cardHtml(kind, title, values, metric = kind) {
  return `<article class="rs485-live-card" data-rs485-kind="${kind}" data-rs485-metric="${metric}" data-online="false">
    <header><h3>${title}</h3><span class="rs485-live-state" data-state>等待采集</span></header>
    <div class="rs485-live-values">${values}</div>
    ${(kind === 'alcohol' || kind === 'smoke') ? '<small class="rs485-demo-rule" data-demo-rule></small>' : ''}
    <div class="rs485-live-curve" data-curve></div>
    <div class="rs485-live-meta"><code data-port>—</code><span data-updated>尚无有效读数</span></div>
    <p class="rs485-live-error" data-error></p></article>`;
}

function alarmStatus(word) {
  if (word === 0) return '灯灭 · 蜂鸣关闭';
  const names = ['黄灯', '绿灯', '红灯', '蜂鸣'];
  const active = [];
  for (const [index, name] of names.entries()) {
    const mode = (word >>> (4 * index)) & 15;
    if (mode === 1) active.push(name + (index === 3 ? '常响' : '常亮'));
    else if (mode === 2) active.push(name + (index === 3 ? '间歇' : '闪烁'));
    else if (mode) active.push(name + '模式 ' + mode);
  }
  return active.join(' · ');
}

function ensureLivePanels() {
  for (const host of document.querySelectorAll('.monitor-page, .acquisition-studio')) {
    if (host.querySelector('[data-rs485-live-panel]')) continue;
    const panel = document.createElement('section');
    panel.className = 'rs485-live-panel';
    panel.dataset.rs485LivePanel = '';
    panel.setAttribute('aria-label', '厂房内部传感器采集');
    panel.innerHTML = '<div class="rs485-live-heading"><h2>厂房内部</h2><span data-rs485-cadence>RS485 实测</span><span class="rs485-live-summary" data-rs485-summary></span></div>' +
      '<div class="rs485-live-grid">' +
      cardHtml('alcohol', '乙醇蒸气浓度', '<div><b data-alcohol>—</b><small>ppm</small></div>') +
      cardHtml('smoke', '烟雾传感器示值', '<div><b data-smoke>—</b><small>ppm</small></div>') +
      cardHtml('environment', '环境温度', '<div><b data-temperature>—</b><small>℃</small></div>', 'temperature') +
      cardHtml('environment', '相对湿度', '<div><b data-humidity>—</b><small>%RH</small></div>', 'humidity') +
      cardHtml('alarm', '声光报警器', '<div><b data-alarm>—</b></div>') +
      '</div><p class="rs485-live-note">曲线为最近 60 次实测，断线或超过 10 秒未更新时停止显示读数。气体演示联动触发时短鸣、红灯闪烁；温湿度单独越界时黄灯闪烁。</p>';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'rs485-live-toggle';
    toggle.textContent = '展开采集详情';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => {
      const expanded = panel.classList.toggle('expanded');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? '收起采集详情' : '展开采集详情';
    });
    panel.querySelector('.rs485-live-heading').append(toggle);
    const anchor = host.querySelector('.p-page-heading');
    if (anchor) anchor.after(panel); else host.prepend(panel);
  }
}

// Preserve the two existing equipment environment displays without assigning
// smoke ppm to a process gas tag in %LEL or mg/m³.
function ensureEnvironmentPanels() {
  if (/^#\/device\/R-103(?:\/(?:overview|cutaway))?$/.test(location.hash)) {
    const host = document.getElementById('p-device-content');
    if (host && !host.querySelector('#rs485-environment')) {
      const panel = document.createElement('section');
      panel.id = 'rs485-environment'; panel.className = 'p-box'; panel.dataset.rs485Environment = '';
      panel.innerHTML = '<div class="p-box-heading"><h2>现场环境温湿度</h2><span data-port>RS485</span></div>' +
        '<dl class="p-definition-list"><dt>环境温度</dt><dd data-temperature>—</dd><dt>相对湿度</dt>' +
        '<dd data-humidity>—</dd><dt>采集状态</dt><dd data-updated>等待采集</dd></dl>';
      host.prepend(panel);
    }
  }
  const card = document.querySelector('#monitor-device-grid [data-monitor-device="R-102"]');
  const footer = card?.querySelector('.monitor-device-foot');
  if (footer && !card.querySelector('#rs485-equipment-environment')) {
    const panel = document.createElement('div');
    panel.id = 'rs485-equipment-environment'; panel.className = 'monitor-equipment-environment';
    panel.dataset.rs485Environment = '';
    panel.innerHTML = '<div><span>环境温度</span><strong data-temperature>—</strong></div>' +
      '<div><span>相对湿度</span><strong data-humidity>—</strong></div>' +
      '<div class="monitor-environment-source"><span data-port>RS485 实测</span><small data-updated>等待采集</small></div>';
    footer.before(panel);
  }
}

function ensureDashboard() {
  const host = document.getElementById('telemetry');
  if (!host || host.querySelector('[data-rs485-dashboard]')) return;
  const panel = document.createElement('div');
  panel.className = 'rs485-dashboard'; panel.dataset.rs485Dashboard = '';
  panel.innerHTML = '<div><a href="#/monitor">厂房内部 ↗</a><span data-physical-count>等待采集</span></div>' +
    '<div><span>乙醇</span><b data-alcohol-summary>—</b></div>' +
    '<div><span>烟雾</span><b data-smoke-summary>—</b></div>' +
    '<div><span>温度</span><b data-env-temperature-summary>—</b></div>' +
    '<div><span>湿度</span><b data-env-humidity-summary>—</b></div>' +
    '<div><span>声光</span><b data-alarm-summary>—</b></div>';
  host.append(panel);
}

function applyAll() {
  ensureLivePanels(); ensureEnvironmentPanels(); ensureDashboard();
  const env = sample?.environment, smoke = sample?.smoke, alcohol = sample?.alcohol;
  const message = sourceMessage();
  const states = {
    environment: readingState('environment', message),
    alarm: readingState('alarm', message),
    smoke: readingState('smoke', message),
    alcohol: readingState('alcohol', message),
  };
  const onlineCount = Object.values(states).filter(state => state.online).length;
  for (const livePanel of document.querySelectorAll('[data-rs485-live-panel]')) {
    livePanel.dataset.allOffline = String(onlineCount === 0);
    const interval = sample?.sampleIntervalMs;
    setText(livePanel, '[data-rs485-cadence]', Number.isFinite(interval) && interval > 0 ? 'RS485 实测 · ' + interval / 1000 + ' 秒采样' : 'RS485 实测');
    setText(livePanel, '[data-rs485-summary]', message || onlineCount + ' / 4 通道在线');
  }
  for (const card of document.querySelectorAll('[data-rs485-kind]')) {
    const kind = card.dataset.rs485Kind, metric = card.dataset.rs485Metric;
    const reading = sample?.[kind], state = states[kind];
    card.dataset.online = String(state.online);
    setText(card, '[data-state]', state.label);
    const portDetails = [reading?.portName, reading?.baudRate && reading.baudRate + ' / 8N1', reading?.slaveId && '站号 ' + reading.slaveId];
    setText(card, '[data-port]', portDetails.filter(Boolean).join(' · ') || '—');
    setText(card, '[data-updated]', state.online ? '采样 ' + time(reading.observedAt) : state.label);
    setText(card, '[data-error]', state.online ? '' : (state.error || ''));
    if (kind === 'alarm') {
      const labels = { temperatureLow: '温度偏低', temperatureHigh: '温度偏高', humidityLow: '湿度偏低', humidityHigh: '湿度偏高', alcoholHigh: '乙醇演示报警', smokeHigh: '烟雾演示报警' };
      const cause = reading?.triggers?.map(key => labels[key]).join('、');
      if (state.online) setText(card, '[data-state]', (reading.linkState === 'external' ? '其他输出已启用' : [cause, reading.unknownInputs?.length ? '部分输入离线' : ''].filter(Boolean).join(' · ')) || state.label);
      setText(card, '[data-alarm]', state.online ? alarmStatus(reading.statusWord) : '—');
      continue;
    }
    const rule = reading?.demoRule;
    if (rule) {
      setText(card, '[data-demo-rule]', '演示联动 · ≥' + rule.triggerPpm + ' ppm 触发 · ≤' + rule.clearPpm + ' ppm 恢复');
      if (state.online && reading.demoAlarmActive) setText(card, '[data-state]', '演示报警');
    } else { setText(card, '[data-demo-rule]', ''); }
    setText(card, '[data-alcohol]', state.online ? String(reading.concentrationPpm) : '—');
    setText(card, '[data-smoke]', state.online ? String(reading.concentrationPpm) : '—');
    setText(card, '[data-temperature]', state.online ? reading.temperatureC?.toFixed(1) ?? '—' : '—');
    setText(card, '[data-humidity]', state.online ? reading.humidityRh?.toFixed(1) ?? '—' : '—');
    const path = state.online ? sparklinePath(histories[metric]) : '';
    const curve = card.querySelector('[data-curve]');
    if (curve.dataset.path !== path) {
      curve.dataset.path = path;
      const curveName = { smoke: '烟雾传感器示值', alcohol: '乙醇蒸气浓度', temperature: '温度', humidity: '湿度' }[metric];
      curve.innerHTML = path ? `<svg viewBox="0 0 280 36" preserveAspectRatio="none" aria-label="最近实测${curveName}曲线"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>` : '';
    }
  }
  for (const panel of document.querySelectorAll('[data-rs485-environment]')) {
    const state = states.environment;
    panel.dataset.online = String(state.online);
    setText(panel, '[data-temperature]', state.online ? env.temperatureC.toFixed(1) + ' ℃' : '—');
    setText(panel, '[data-humidity]', state.online ? env.humidityRh.toFixed(1) + ' %RH' : '—');
    setText(panel, '[data-port]', ['RS485 实测', env?.portName].filter(Boolean).join(' · '));
    setText(panel, '[data-updated]', state.online ? '最近采集 ' + time(env.observedAt) : state.label);
  }
  for (const panel of document.querySelectorAll('[data-rs485-dashboard]')) {
    setText(panel, '[data-physical-count]', message || onlineCount + ' / 4 台在线');
    setText(panel, '[data-alarm-summary]', states.alarm.online ? alarmStatus(sample.alarm.statusWord) : states.alarm.label);
    setText(panel, '[data-alcohol-summary]', states.alcohol.online ? alcohol.concentrationPpm + ' ppm' : states.alcohol.label);
    setText(panel, '[data-smoke-summary]', states.smoke.online ? smoke.concentrationPpm + ' ppm' : states.smoke.label);
    setText(panel, '[data-env-temperature-summary]', states.environment.online ? env.temperatureC.toFixed(1) + ' ℃' : states.environment.label);
    setText(panel, '[data-env-humidity-summary]', states.environment.online ? env.humidityRh.toFixed(1) + ' %RH' : states.environment.label);
    const rowStates = [
      ['[data-alcohol-summary]', states.alcohol.online, '乙醇蒸气浓度', alcohol?.portName],
      ['[data-smoke-summary]', states.smoke.online, '烟雾传感器示值', smoke?.portName],
      ['[data-env-temperature-summary]', states.environment.online, '环境温度', env?.portName],
      ['[data-env-humidity-summary]', states.environment.online, '相对湿度', env?.portName],
      ['[data-alarm-summary]', states.alarm.online, '声光报警器', sample?.alarm?.portName],
    ];
    for (const [selector, online, label, port] of rowStates) {
      const row = panel.querySelector(selector)?.parentElement;
      if (row) {
        row.dataset.online = String(online);
        const tip = port ? label + ' · ' + port : label;
        if (row.title !== tip) row.title = tip;
      }
    }
  }
}

async function fetchRs485Sample() {
  for (const url of ['./api/rs485/sensors', './assets/rs485-sensors.json']) {
    try {
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
      if (response.ok) return await response.json();
    } catch {}
  }
  throw Error('RS485 sample unavailable');
}

async function refresh() {
  if (document.hidden) return;
  applyAll();
  if (inFlight || Date.now() < nextRead) return;
  inFlight = true; nextRead = Date.now() + 1000;
  try {
    const value = await fetchRs485Sample();
    // A successful file read alone is not a successful sensor measurement.
    if (value?.schemaVersion !== 2 || value.source !== 'modbus-rtu' || !Number.isFinite(value.collectedAt)) {
      throw new SyntaxError('Invalid RS485 sample');
    }
    consecutiveFailures = 0;
    sample = value;
    if (sourceMessage()) return;
    rememberSample(histories.smoke, sample?.smoke, 'smoke');
    rememberSample(histories.alcohol, sample?.alcohol, 'alcohol');
    rememberSample(histories.temperature, sample?.environment, 'temperature');
    rememberSample(histories.humidity, sample?.environment, 'humidity');
  } catch (error) {
    consecutiveFailures++;
    if (consecutiveFailures >= 2 || !sample) {
      sample = null;
      feedMessage = error instanceof SyntaxError ? '格式异常' : '读取失败';
    }
    nextRead = Date.now() + 2000;
  }
  finally { inFlight = false; applyAll(); }
}

// Keep the existing app import and collector callback compatible.
export function refreshRs485Environment() { void refresh(); }
export function currentEnvironment() {
  const reading=sample?.environment;
  return { reading, lastValid:histories.temperature.at(-1)?.at, ...readingState('environment') };
}
const timer = setInterval(() => void refresh(), 1000);
addEventListener('hashchange', () => setTimeout(() => void refresh(), 60));
function refreshNow() { nextRead = 0; void refresh(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshNow(); });
addEventListener('focus', refreshNow);
addEventListener('pagehide', event => { if (!event.persisted) clearInterval(timer); });
void refresh();

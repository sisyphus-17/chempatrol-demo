const format = new Intl.NumberFormat('zh-CN');
const maxSamples = 60;

export function createDemoLive(data, baseline, render) {
  const series = new Map();
  let firstSample = null;
  let lastSample = null;
  let displayed = false;

  return function update(state) {
    const simulated = state.config.mode === 'simulated';
    const at = state.lastSuccess;
    if (!simulated) {
      firstSample = lastSample = null;
      series.clear();
      if (displayed) {
        data.batch = baseline.batch;
        data.energy = baseline.energy;
        data.hourly = baseline.hourly;
        data.energySeries = baseline.energySeries;
        render(false);
        displayed = false;
      }
      return;
    }
    if (!Number.isFinite(at) || !state.running || state.status !== 'connected'
        || Date.now() - at > state.config.staleAfter) {
      if (displayed) render(false);
      return;
    }
    firstSample ??= at;
    const tick = Math.max(0, (at - firstSample) / state.config.interval);
    const newSample = at !== lastSample;

    for (const [index, device] of data.devices.entries()) {
      for (const [key, seed] of Object.entries(device.telemetry)) {
        if (device.telemetryQuality[key]?.quality !== 'snapshot' || !Number.isFinite(seed)) continue;
        const metric = data.metricUnits[key];
        if (!metric) continue;
        const precision = metric.digits ?? 1;
        const amplitude = Math.max(10 ** -precision * 2, Math.abs(seed) * 0.025);
        const varied = seed + amplitude * Math.sin(tick * 0.62 + index * 0.73 + key.length * 0.31);
        const lower = seed < 0 ? -Infinity : 0;
        const upper = metric.unit === '%' || metric.unit === '%RH' ? 100 : Infinity;
        const value = seed === 0 ? 0 : Number(Math.max(lower, Math.min(upper, varied)).toFixed(precision + 1));
        device.telemetry[key] = value;
        device.telemetryQuality[key] = {
          quality: 'good', label: '模拟读数', source: 'simulated',
          simulatedOnly: true, at, tone: 'neutral', usable: true,
        };
        device.acquisition.demoTelemetry = true;

        const id = device.id + '.' + key;
        if (!series.has(id)) series.set(id, []);
        const samples = series.get(id);
        if (newSample) {
          samples.push({ value, at });
          if (samples.length > maxSamples) samples.shift();
        }
        data.history[id] = samples.map(sample => sample.value);
        data.historyTimes[id] = samples.map(sample => sample.at);
        if (!data.historyKeys.some(item => item.device === device.id && item.key === key)) {
          data.historyKeys.push({ device: device.id, key, label: device.id + ' · 模拟' });
        }
      }
    }

    if (!newSample) return;
    lastSample = at;
    displayed = true;
    const produced = Math.min(Math.floor(tick), baseline.batch.plan - baseline.batch.done);
    const done = baseline.batch.done + produced;
    data.batch = {
      ...baseline.batch, done,
      qualified: baseline.batch.qualified + produced - Math.floor(produced / 80),
    };
    const elec = baseline.energy.elec + Math.round(tick * 7.4);
    data.energy = {
      ...baseline.energy, elec, water: baseline.energy.water + Math.floor(tick / 2),
      unitEnergy: elec / done,
    };
    data.hourly = baseline.hourly.map((row, index, rows) => index === rows.length - 1
      ? { ...row, real: Math.round(row.real + 9 * Math.sin(tick * 0.35)) } : row);
    data.energySeries = baseline.energySeries.map((row, index, rows) => index >= rows.length - 2
      ? { ...row, elec: Math.round(row.elec + 19 * Math.sin(tick * 0.41)) } : row);
    render(true);
  };
}

export function renderDemoOverview(data, active) {
  const set = (id, value) => { document.getElementById(id).textContent = value; };
  const valueWithUnit = (id, value, unit) => {
    const small = document.createElement('small');
    small.textContent = unit;
    document.getElementById(id).replaceChildren(String(value), small);
  };
  const { batch, energy } = data;
  valueWithUnit('kpi-0', format.format(batch.done), 't');
  valueWithUnit('kpi-1', (100 * batch.qualified / batch.done).toFixed(2), '%');
  document.querySelector('#kpi-0 + .kpi-note').textContent =
    (active ? '模拟 · ' : '示例 · ') + '计划 ' + format.format(batch.plan) + ' t · 完成 ' + (100 * batch.done / batch.plan).toFixed(1) + '%';
  document.querySelector('#kpi-1 + .kpi-note').textContent =
    (active ? '模拟 · ' : '示例 · ') + '合格产量 ' + format.format(batch.qualified) + ' t';
  set('energy-electric', format.format(energy.elec));
  set('energy-unit', energy.unitEnergy.toFixed(1));
  set('energy-water', format.format(energy.water));
  document.querySelector('.energy-panel .eyebrow').textContent = active ? '模拟 · 示例日累计' : '示例日累计';
}

export function renderDemoSoapLevel(data) {
  const reactor = data.devices.find(device => device.id === 'R-102');
  const sample = reactor?.telemetryQuality?.level;
  const reading = reactor?.telemetry?.level;
  const value = document.querySelector('.line-card[data-view="soap"] .line-stats > div:last-child b');
  if (!value) return;
  const simulated = sample?.simulatedOnly && sample.usable && Number.isFinite(reading);
  value.previousElementSibling.textContent = simulated ? '模拟液位' : '釜内液位';
  if (!simulated) return;
  const unit = document.createElement('small');
  unit.textContent = ' %';
  value.replaceChildren(reading.toFixed(1), unit);
}

const metricLabels = {
  temperature: '温度', outletTemp: '出口温度', pressure: '压力', deltap: '压差',
  level: '液位', flow: '流量', vibration: '振动', current: '电流', power: '功率',
  speed: '转速', position: '位置', battery: '电量', value: '仪表读数',
};

export function renderDemoCutaway(data) {
  const host = document.querySelector('#p-device-content:has(.equipment-cutaway)');
  if (!host) return;
  const id = location.hash.split('/')[2];
  const device = data.devices.find(entry => entry.id === id);
  const readings = Object.entries(device?.telemetryQuality ?? {})
    .filter(([, sample]) => sample.simulatedOnly && sample.usable);
  let panel = host.querySelector('.demo-cutaway-readings');
  if (!readings.length) {
    panel?.remove();
    return;
  }
  if (!panel) {
    panel = document.createElement('section');
    panel.className = 'p-box demo-cutaway-readings';
    const heading = document.createElement('div');
    heading.className = 'p-box-heading';
    const title = document.createElement('h2');
    title.textContent = '运行参数 · 模拟';
    heading.append(title);
    const list = document.createElement('dl');
    list.className = 'p-definition-list';
    panel.append(heading, list);
    host.append(panel);
  }
  const rows = readings.flatMap(([key]) => {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    const metric = data.metricUnits[key];
    term.textContent = metricLabels[key] ?? key;
    description.textContent = device.telemetry[key].toFixed(metric.digits ?? 1) + ' ' + metric.unit;
    return [term, description];
  });
  panel.querySelector('dl').replaceChildren(...rows);
}

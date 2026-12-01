export const STALE_AFTER = 10000;

export function sensorState(reading, kind, now = Date.now()) {
  if (!reading) return { online: false, label: '等待采集' };
  if (reading.status !== 'online') return { online: false, label: '通信中断', error: reading.error || '' };
  const at = reading.observedAt;
  if (!Number.isFinite(at) || now - at < -1000 || now - at > STALE_AFTER) {
    return { online: false, label: '数据已过期' };
  }
  if (kind === 'alarm') {
    const valid = Number.isInteger(reading.statusWord) && reading.statusWord >= 0 && reading.statusWord <= 65535;
    return { online: valid, label: valid ? '实时回读' : '状态字无效' };
  }
  const isConcentration = kind === 'smoke' || kind === 'alcohol';
  const valid = isConcentration
    ? Number.isFinite(reading.concentrationPpm) && reading.concentrationPpm >= 0 && reading.concentrationPpm <= 65535
    : Number.isFinite(reading.temperatureC) && reading.temperatureC >= -40 && reading.temperatureC <= 125
      && Number.isFinite(reading.humidityRh) && reading.humidityRh >= 0 && reading.humidityRh <= 100;
  return valid ? { online: true, label: '实时采集' } : { online: false, label: '读数无效' };
}

export function rememberSample(history, reading, kind, now = Date.now()) {
  if (!sensorState(reading, kind, now).online) return;
  if (history.length && reading.observedAt <= history.at(-1).at) return;
  const value = kind === 'smoke' || kind === 'alcohol' ? reading.concentrationPpm : kind === 'temperature' ? reading.temperatureC : reading.humidityRh;
  history.push({ at: reading.observedAt, value });
  if (history.length > 60) history.shift();
}

export function sparklinePath(history) {
  if (history.length < 2) return '';
  let low = Math.min(...history.map(p => p.value)), high = Math.max(...history.map(p => p.value));
  if (high - low < 0.5) { high += 0.25; low -= 0.25; }
  const start = history[0].at, span = history.at(-1).at - start;
  return history.map((p, index) => {
    const x = ((p.at - start) / span * 280).toFixed(1);
    const y = (4 + (1 - (p.value - low) / (high - low)) * 28).toFixed(1);
    // Leave gaps when no valid measurement was received for more than 5 seconds.
    return (index === 0 || p.at - history[index - 1].at > 5000 ? 'M' : 'L') + x + ',' + y;
  }).join(' ');
}

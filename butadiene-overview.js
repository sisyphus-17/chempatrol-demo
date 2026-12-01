export function loadSimulationBindings(points, bindings) {
  for (const point of points) {
    if (point.simulatedOnly && point.deviceId && point.metricKey) {
      bindings[point.tag] = [point.deviceId, point.metricKey];
    }
  }
}

export function renderButadieneOverview(collector, state) {
  const card = document.querySelector('.line-card[data-view="bd"]');
  if (!card) return;
  const simulated = state.config.mode === "simulated";
  let fresh = 0;
  for (const value of card.querySelectorAll("[data-simulated-tag]")) {
    const point = simulated ? collector.point(value.dataset.simulatedTag) : null;
    const reading = point?.usable ? point.sample?.value : null;
    if (Number.isFinite(reading)) fresh++;
    value.textContent = Number.isFinite(reading) ? reading.toFixed(1) + "%" : "—";
  }
  card.querySelector("#bd-simulated-source").textContent = !simulated ? "仅模拟通道采集"
    : fresh ? "模拟 · 数据更新中" : "模拟 · 等待采集";
}

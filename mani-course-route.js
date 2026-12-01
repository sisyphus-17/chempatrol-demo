const distance = (from, to) => Math.hypot(to[0] - from[0], to[1] - from[1]);

function projectOntoPerimeter(ring, lengths, point) {
  let best;
  for (const [i, from] of ring.entries()) {
    const to = ring[(i + 1) % ring.length], length = lengths[i + 1] - lengths[i];
    if (!length) continue;
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const t = Math.max(0, Math.min(1, ((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / length ** 2));
    const xy = [from[0] + t * dx, from[1] + t * dy];
    const offset = distance(point, xy);
    if (!best || offset < best.offset) best = {xy, offset, at: lengths[i] + t * length};
  }
  return best;
}

export function perimeterRoute(ring, from, to, direction) {
  if (!from || !to || ring.length < 2) return null;
  const lengths = [0];
  for (const [i, point] of ring.entries()) lengths.push(lengths[i] + distance(point, ring[(i + 1) % ring.length]));
  const total = lengths.at(-1);
  if (!total) return null;
  const start = projectOntoPerimeter(ring, lengths, from);
  const end = projectOntoPerimeter(ring, lengths, to);
  const offset = (a, b) => ((b - a) % total + total) % total;
  const clockwise = offset(start.at, end.at);
  const useClockwise = direction === "cw" || direction !== "ccw" && clockwise <= offset(end.at, start.at);
  const along = at => useClockwise ? offset(start.at, at) : offset(at, start.at);
  const length = along(end.at);
  const middle = ring.map((xy, i) => ({xy, at: along(lengths[i])}))
    .filter(point => point.at > 1e-7 && point.at < length - 1e-7)
    .sort((a, b) => a.at - b.at);
  return {
    points: [from, start.xy, ...middle.map(point => point.xy), end.xy, to],
    length: start.offset + length + end.offset,
  };
}

export function middleEntrances(plan) {
  const top = plan.stations.find(station => station.id === "P5");
  const bottom = plan.stations.find(station => station.id === "P6");
  return top && bottom ? [top.xy, bottom.xy] : null;
}

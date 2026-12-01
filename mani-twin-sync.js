const clamp = (value, lower, upper) => Math.max(lower, Math.min(upper, value));

// Measure the start along the printed circuit in metres, in the same
// direction as the preview path. The twin uses that phase on its own route.
export function identifyStart(pose, course) {
  if (!Array.isArray(pose) || pose.length < 3 || !pose.slice(0, 3).every(Number.isFinite) ||
      !course?.printUV?.length) return { offset: 0, direction: 1 };

  const [width, height] = course.printSizeM;
  const points = course.printUV.map(([u, v]) => [u * width, v * height]);
  const [x, y, heading] = pose;
  let length = 0;
  let best = { error: Infinity, metre: 0, direction: 1 };
  for (const [index, [x0, y0]] of points.entries()) {
    const [x1, y1] = points[(index + 1) % points.length];
    const dx = x1 - x0, dy = y1 - y0;
    const span = Math.hypot(dx, dy);
    if (!span) continue;
    const f = clamp(((x - x0) * dx + (y - y0) * dy) / (span * span), 0, 1);
    const error = Math.hypot(x - x0 - f * dx, y - y0 - f * dy);
    if (error < best.error) {
      const along = Math.cos(heading) * dx + Math.sin(heading) * dy;
      best = { error, metre: length + f * span, direction: along < 0 ? -1 : 1 };
    }
    length += span;
  }
  return { offset: length ? (best.metre % length) / length : 0, direction: best.direction };
}

function completedLapSeconds(crossings, laps) {
  if (!laps || !Array.isArray(crossings)) return null;
  const recent = crossings.at(-1), previous = crossings.at(-2);
  if (recent?.lap != null && recent.lap !== laps) return null;
  if (laps > 1 && previous?.lap != null && previous.lap !== laps - 1) return null;
  const before = laps === 1 ? 0 : previous?.elapsedS;
  if (!Number.isFinite(before) || !Number.isFinite(recent?.elapsedS) ||
      before < 0 || recent.elapsedS <= before) return null;
  return Math.round((recent.elapsedS - before) * 100) / 100;
}

export function twinFrame(state, course, online) {
  const start = identifyStart(state?.startPrint, course);
  const registered = state?.motionProfile === "registered_circuit";
  const laps = registered && Number.isInteger(state.laps) ? Math.max(0, state.laps) : 0;
  const trackLength = registered && (state.trackLengthM || state.lengthM);
  const tracked = Number.isFinite(trackLength) && trackLength > 0 &&
    Number.isFinite(state.trackProgressM) && (state.odometryM > 0.005 || laps > 0);
  const complete = registered && state.phase === "completed" && state.stopConfirmed === true && laps > 0;
  const fraction = tracked && !complete ? clamp(state.trackProgressM / trackLength - laps, 0, 0.999999) : 0;
  let status = "waiting";
  if (!online || state?.reason === "robot_offline") status = "offline";
  else if (complete) status = "complete";
  else if (state?.phase === "interrupted" || state?.stopConfirmed === false && !state.active) status = "unconfirmed";
  else if (state?.stopConfirmed === true && !state.active) status = "stopped";
  else if (state?.active && (state.stopRequested || state.phase === "stopping")) status = "stopping";
  else if (state?.phase === "blocked" || state?.phase === "cancelled") status = "blocked";
  else if (state?.active && state.phase === "running") {
    if (state.acquiring) status = "approach";
    else if (registered && state.trackStatus && !["clear", "slowing_for_clearance"].includes(state.trackStatus)) status = "holding";
    else if (tracked && (state.trackProgressM > 0 || laps > 0)) status = "moving";
  }
  return { ...start, runId: state?.runId, turns: laps + fraction, laps, status,
    lapSeconds: registered ? completedLapSeconds(state.lapCrossings, laps) : null };
}

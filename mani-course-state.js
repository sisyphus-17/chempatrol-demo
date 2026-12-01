const staleAfterMs = 2500;
const maximumTrailPoints = 1200;

export function courseServiceUrl(platform = location) {
  const port = Number(platform.port || 80);
  const host = platform.hostname && platform.hostname.includes(":") ? `[${platform.hostname}]` : (platform.hostname || "127.0.0.1");
  return `http://${host}:${port <= 54863 ? port + 10672 : port - 10672}`;
}

export async function readCourse(path) {
  const response = await fetch(courseServiceUrl() + path, {
    cache: "no-store", signal: AbortSignal.timeout(2300),
  });
  if (!response.ok) throw new Error(`MANI course service: ${response.status}`);
  return response.json();
}

export const courseStatusText = {
  waiting: "等待实车巡检",
  locating: "正在确认实车位置",
  moving: "实车定位同步中",
  holding: "实车等待通行",
  stopping: "实车正在停车",
  stale: "定位更新中断 · 保留最近位置",
  offline: "巡检服务未连接",
  complete: "上次巡检完成 · 已停稳",
  stopped: "上次停车位置 · 已停稳",
  unconfirmed: "上次位置 · 停车待确认",
  blocked: "实车未通过启动检查",
};

export function createCourseMirror() {
  let state, online = false, pose = null, lastPoseAt = -Infinity, breakTrail = true;
  let trail = {points: []};

  function update(next, connected, now = performance.now()) {
    online = connected;
    if (!online) {
      breakTrail = true;
      return;
    }
    if (state?.runId !== next?.runId) {
      pose = null;
      lastPoseAt = -Infinity;
      breakTrail = true;
      trail = {points: []};
    }
    state = next;
    const input = next?.printPose;
    if (input?.length !== 3 || !input.every(Number.isFinite) || input.every((value, i) => value === pose?.[i])) return;
    pose = input.slice();
    if (next.mode === "run" || next.mode === "patrol") {
      const last = trail.points.at(-1);
      const distance = last ? Math.hypot(last.pose[0] - pose[0], last.pose[1] - pose[1]) : Infinity;
      if (distance >= .012) {
        trail = {points: [...trail.points.slice(1 - maximumTrailPoints), {
          pose, connected: !breakTrail && now - lastPoseAt <= staleAfterMs && distance <= .42,
        }]};
        breakTrail = false;
      }
    }
    lastPoseAt = now;
  }

  function frame(now = performance.now()) {
    let status = "waiting";
    if (!online) status = "offline";
    else if (state?.phase === "blocked") status = "blocked";
    else if (state?.active) {
      if (state.stopRequested || state.phase === "stopping") status = "stopping";
      else if (state.phase !== "running") status = "locating";
      else if (now - lastPoseAt > staleAfterMs) status = pose ? "stale" : "locating";
      else if (state.trackStatus && !["clear", "slowing_for_clearance"].includes(state.trackStatus)) status = "holding";
      else status = "moving";
    } else if (state?.stopConfirmed === true) status = state.phase === "completed" ? "complete" : "stopped";
    else if (state?.phase === "interrupted" || state?.stopConfirmed === false) status = "unconfirmed";

    const six = state?.routeProfile === "six-fixed-v1";
    const visited = six ? (state.stationPassages || []).map(({id}) => id) : [];
    const order = six ? state.stationOrder || [] : [];
    const active = online && !!state?.active;
    const next = active ? order[visited.length] : null;
    const leg = six && active && state.phase === "running" && !state.acquiring && !state.stopRequested
      ? state.stationLegs?.[visited.length] : null;
    return {
      runId: state?.runId, active: !!state?.active, pose, lastPoseAt, status, trail, order, visited, next,
      leg: leg ? {
        to: leg.to, direction: leg.direction,
        start: visited.length ? state.stationPassages.at(-1).printPose : state.startPrint,
        finish: leg.to === "HOME" ? state.finishPrint : null,
      } : null,
    };
  }

  return {update, frame};
}

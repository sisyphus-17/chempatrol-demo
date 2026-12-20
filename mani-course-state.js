import {serviceEndpoints} from './service-endpoints.js';
const staleAfterMs = 2500;
const maximumTrailPoints = 1200;

export function isCompetitionPatrol(row) {
  return row?.displayLayout === 'competition-357x245'
    && ['six-fixed-v1', 'custom-route-v1'].includes(row.routeProfile);
}

export function competitionPoseExplanation(row) {
  if (row?.reason !== 'competition_pose_ambiguous') return '';
  const fit = row.alignment?.markerlessStart?.fit;
  const limit = Number.isFinite(fit?.scoreLimitM) ? fit.scoreLimitM : .036;
  let message = '比赛场雷达定位未通过，本次发车已拦截。';
  if (fit?.reason === 'insufficient_echoes') {
    message += '可用于匹配的稳定回波数量不足。';
  } else if (Number.isFinite(fit?.scoreM) && fit.scoreM >= limit) {
    message += '最佳候选匹配分为 ' + (fit.scoreM * 1000).toFixed(1) + ' mm，要求低于 ' + (limit * 1000).toFixed(0) + ' mm。';
  } else if (Number.isFinite(fit?.interiorSupport) && fit.interiorSupport < .75) {
    message += '场内有效匹配比例不足 75%。';
  } else if (Number.isFinite(fit?.scoreM)) {
    message += '现有雷达回波不足以区分候选车位。';
  }
  return message + '核对车位、车头方向与雷达视野后，重新做发车检查。';
}

export function patrolOutcome(row) {
  const order = Array.isArray(row?.stationOrder) ? row.stationOrder : [];
  const visits = (row?.stationPassages || []).map(v => v.id);
  const total = Number.isInteger(row?.stationTotal) ? row.stationTotal : order.length || null;
  const atEnd = row?.finishMode === 'last', returns = row?.finishMode === 'return';
  let plan = '固定站点巡检';
  if (row?.routeProfile === 'custom-route-v1') plan = '手绘路线';
  else if (total === 1) plan = '单站巡检';
  else if (order.join() === 'P3,P6,P4,P1,P5,P2' && total === 6) plan = returns ? '指定六站返程' : '指定六站点序';
  else if (order.length === 6) plan = '自选六站路线';
  const stationsComplete = (row?.status ?? row?.phase) === 'completed' && !row?.reason && row.stopConfirmed === true
    && total > 0 && visits.length === total && order.length === total && new Set(order).size === total
    && visits.every((id,i) => id === order[i]);
  const complete = stationsComplete && (!isCompetitionPatrol(row) || atEnd || returns);
  return {visits,total,plan,complete,stationsComplete,finish:returns?'返航至出发位':atEnd?'末站停车':''};
}

export function courseServiceUrl(platform = globalThis.location) {
  return serviceEndpoints(platform).course;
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

    const six = ["six-fixed-v1", "custom-route-v1"].includes(state?.routeProfile);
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

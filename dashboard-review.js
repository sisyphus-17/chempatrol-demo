const levels = { emergency: '紧急', critical: '严重', major: '一般', minor: '提示' };
const severity = { emergency: 0, critical: 1, major: 2, minor: 3 };
const stages = { unhandled: '待处理', processing: '处理中', handled: '已闭环' };
const sources = { iot: '传感器', robot: '巡检', ai: '分析', vision: '视觉留证' };
const formatTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
let nextEvidenceCheck = 0, evidenceInFlight = false;

export function renderReviewSummary(alarms) {
  const count = { unhandled: 0, processing: 0, handled: 0 };
  const open = [];
  for (const alarm of alarms) {
    if (!Object.hasOwn(count, alarm.state)) continue;
    count[alarm.state]++;
    if (alarm.state !== 'handled') open.push(alarm);
  }
  for (const [state, amount] of Object.entries(count)) {
    document.getElementById('dashboard-review-' + state).textContent = String(amount);
  }
  const priority = open.sort((a, b) =>
    (severity[a.level] ?? 4) - (severity[b.level] ?? 4)
    || Number(a.state === 'processing') - Number(b.state === 'processing')
    || String(b.time ?? '').localeCompare(String(a.time ?? ''))
  )[0];
  const focus = document.getElementById('dashboard-review-focus');
  const detail = document.getElementById('dashboard-review-detail');
  const cta = document.getElementById('dashboard-review-cta');
  focus.hidden = !priority;
  detail.hidden = Boolean(priority);
  if (priority) {
    const targetHref = '#/alarms/' + encodeURIComponent(priority.id);
    focus.href = targetHref;
    if (cta) {
      cta.href = targetHref;
      cta.title = '进入 ' + priority.deviceId + '（' + priority.id + '）复核';
    }
    focus.dataset.level = priority.level;
    focus.children[0].textContent = (levels[priority.level] ?? '待关注') + ' · ' + priority.deviceId;
    focus.children[1].textContent = priority.type;
    focus.title = [priority.deviceId, priority.type, sources[priority.source], stages[priority.state], priority.time]
      .filter(Boolean).join(' · ');
  } else if (cta) {
    cta.href = '#/alarms';
    cta.title = '打开报警复核中心';
  }
}

export async function refreshReviewEvidence() {
  if (evidenceInFlight || document.hidden || !['', '#/dashboard'].includes(location.hash) || Date.now() < nextEvidenceCheck) return;
  evidenceInFlight = true;
  nextEvidenceCheck = Date.now() + 2000;
  const link = document.getElementById('dashboard-review-evidence');
  try {
    const pages = await Promise.all(['anomalies','records'].map(async path=>{
      const response=await fetch('/api/mani/'+path,{cache:'no-store',signal:AbortSignal.timeout(3000)});
      if(!response.ok)throw Error('Evidence list unavailable');
      return (await response.json()).records;
    }));
    const records=pages.flat().sort((a,b)=>String(b.capturedAt).localeCompare(String(a.capturedAt)));
    const pending = records.filter(record => record.review?.status === 'pending');
    link.textContent = '巡检待复核 ' + pending.length + ' ↗';
    const latest = pending[0];
    const at = latest ? Date.parse(latest.createdAt) : NaN;
    link.title = latest
      ? ['最新待复核记录', latest.equipmentId, latest.finding?.title, Number.isFinite(at) ? formatTime.format(at) : null]
        .filter(Boolean).join(' · ')
      : '打开 MANI 异常记录';
  } catch {
    nextEvidenceCheck = Date.now() + 10000;
    link.textContent = 'MANI 留证 ↗';
    link.title = '暂时无法读取待审数量，点击打开异常记录';
  } finally { evidenceInFlight = false; }
}

const API = '/api/vision/live';
const LABELS = { WELD_AREA: '焊缝区域', POROSITY: '疑似气孔', GAS_PLUME: '疑似羽流' };

/** Platform context -> live page: carry the current device route and a safe return target. */
function liveEntryHref() {
  const hash = typeof location !== 'undefined' ? (location.hash || '') : '';
  const device = /#\/device\/([^/?#]+)/.exec(hash);
  const params = new URLSearchParams({ from: 'index.html' + hash });
  if (device) params.set('equipmentId', decodeURIComponent(device[1]));
  return './live.html?' + params.toString();
}

/** Page-only entry script: every platform page gets a real page link, never a dialog. */
export function installLiveEntry() {
  const hosts = document.querySelectorAll('.cockpit > .topbar > .header-right, .p-topbar');
  if (!hosts.length) return;
  for (const host of hosts) {
    if (host.querySelector(':scope > .live-entry')) continue;
    const entry = document.createElement('a');
    entry.className = 'live-entry';
    entry.href = liveEntryHref();
    entry.textContent = 'AI实时监测';
    entry.setAttribute('aria-label', '打开 AI实时监测页面');
    if (host.matches('.header-right')) host.prepend(entry);
    else host.insertBefore(entry, host.querySelector(':scope > .p-topbar-right'));
  }
}

export function validateStart(value) {
  if (!Number.isInteger(value.camera) || value.camera < 0 || value.camera > 7) return '请选择 0–7 范围内的 USB 摄像头编号。';
  if (!['preview', 'weld', 'ogi'].includes(value.model)) return '请选择受支持的模式。';
  if (!value.equipmentId || typeof value.equipmentId !== 'string') return '请选择关联设备。';
  if (![5, 10, 15, 30].includes(value.fps)) return '请选择 5 / 10 / 15 / 30 fps 目标。';
  if (value.model === 'ogi' && value.ogiConfirmed !== true) return 'OGI 研究模式必须确认已连接专用 OGI 气体成像设备。';
  return '';
}
export function reviewNoteError(note) {
  return typeof note !== 'string' || note.length > 1000 ? '复核备注不能超过 1000 字符。' : '';
}
export function createLiveState() {
  return { generation: 0, sessionId: '', phase: 'stopped', lastSequence: -1, displayedSequence: -1, displayedAt: 0, receivedAt: 0 };
}
export function beginStart(state) {
  Object.assign(state, { generation: state.generation + 1, sessionId: '', phase: 'starting', lastSequence: -1, displayedSequence: -1, displayedAt: 0, receivedAt: 0 });
  return state.generation;
}
export function adoptSession(state, generation, status) {
  if (generation !== state.generation || state.phase !== 'starting' ||
    typeof status?.sessionId !== 'string' || !status.sessionId || !['starting', 'running'].includes(status.state)) return false;
  state.sessionId = status.sessionId;
  state.phase = status.state;
  return true;
}
export function cancelSession(state) {
  const id = state.sessionId;
  Object.assign(state, { generation: state.generation + 1, sessionId: '', phase: 'stopped', lastSequence: -1, displayedSequence: -1, displayedAt: 0, receivedAt: 0 });
  return id;
}
export function acceptFrame(state, generation, sessionId, frame, now) {
  if (generation !== state.generation || sessionId !== state.sessionId || !sessionId ||
    !['starting', 'running'].includes(state.phase) || !Number.isSafeInteger(frame?.sequence) || frame.sequence < 0 || frame.sequence <= state.lastSequence) return false;
  state.lastSequence = frame.sequence;
  state.receivedAt = now;
  return true;
}
export function canRender(state, generation, sessionId, frame, now) {
  const at = Date.parse(frame?.captured_at);
  return generation === state.generation && Boolean(sessionId) && sessionId === state.sessionId &&
    ['starting', 'running'].includes(state.phase) && frame.sequence === state.lastSequence &&
    frame.sequence > state.displayedSequence && Number.isFinite(at) && at <= now + 1000 && now - at < 4000;
}
export function isFrameStale(state, now) {
  return state.displayedAt > 0 && now - state.displayedAt >= 4000;
}
export function framePath(sessionId, sequence) {
  return `${API}/frame?sessionId=${encodeURIComponent(sessionId)}&after=${Math.max(0, sequence)}`;
}
export function safeJpegUrl(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 16 * 1024 * 1024 &&
    value.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(value) && /^[A-Za-z0-9+/]*={0,2}$/.test(value) ?
    `data:image/jpeg;base64,${value}` : '';
}
export function visibleBoxes(value) {
  return (Array.isArray(value) ? value : []).filter((item) => Object.hasOwn(LABELS, item?.label) &&
    Number.isFinite(item.score) && Array.isArray(item.box) && item.box.length === 4 &&
    item.box.every(Number.isFinite) && item.box[0] >= 0 && item.box[1] >= 0 &&
    item.box[2] > 0 && item.box[3] > 0 && item.box[0] + item.box[2] <= 1.001 &&
    item.box[1] + item.box[3] <= 1.001).map((item) => ({ ...item, text: LABELS[item.label] }));
}

if (typeof document !== 'undefined' && document.querySelector('.cockpit')) {
  const start = () => {
    installLiveEntry();
    const observer = new MutationObserver((items) => {
      if (items.some((item) => [...item.addedNodes].some((added) => added.nodeType === 1 &&
        (added.matches('.p-topbar, .topbar, .header-right') || added.querySelector('.p-topbar, .topbar, .header-right'))))) installLiveEntry();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

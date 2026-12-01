import {navigatePlatform} from "./platform-fullscreen.js";
import {workspaceView} from "./workspace-navigation.js";
/**
 * AI 实时监测独立页面控制器：USB 摄像头实时视觉（焊缝/气孔研究、OGI 研究）
 * 加气体扩散模拟监测（模拟，不是真实气体检测）。不自动报警、不联动设备。
 */
import {
  validateStart, reviewNoteError, createLiveState, beginStart, adoptSession, cancelSession,
  acceptFrame, canRender, isFrameStale, framePath, safeJpegUrl, visibleBoxes,
} from './live-panel.js';
import { GasPlumeSimulation } from './gas-simulation.js';
import { evaluateGasHazard, gasBoxStyle, formatGasDecimal } from './gas-hazard.js';
import { CameraBoxStabilizer } from './box-stabilizer.js';

const API = '/api/vision/live';
const GAS_TAG = 'GT-201';
const GAS_FIRST = 25;
const GAS_SECOND = 50;
const REVIEWS = { pending: '待人工复核', confirmed: '人工已确认研究结果', rejected: '人工已否决' };
const MODEL_NAMES = { PREVIEW: '仅预览', WELD_RESEARCH: '焊缝 / 气孔研究', OGI_RESEARCH: '专用 OGI 羽流研究' };
const LEVEL_TEXT = { UNKNOWN: '未评估（模拟）', BELOW: '低于一级阈值（模拟）', FIRST: '一级报警（模拟）', SECOND: '二级报警（模拟）' };
const SCENARIOS = { normal: 0.9, first: 30, second: 60 };
const $ = (id) => document.getElementById(id);
const PAGE_PARAMS = new URLSearchParams(location.search);
const INCOMING_EQUIPMENT = (PAGE_PARAMS.get('equipmentId') || '').trim();
const RETURN_TARGET = safeReturnTarget(PAGE_PARAMS.get('from'));
function safeReturnTarget(value) {
  if (typeof value !== 'string' || !/^(?:index|tank-camera|mani)\.html/.test(value)) return '';
  try {
    const target = new URL(value, location.href);
    return target.origin === location.origin && /\/(?:index|tank-camera|mani)\.html$/.test(target.pathname) ? value : '';
  } catch { return ''; }
}

const dom = {
  camera: $('lp-camera'), model: $('lp-model'), equipment: $('lp-equipment'), fps: $('lp-fps'),
  gasEnabled: $('lp-gas-enabled'), gasSource: $('lp-gas-source'),
  start: $('lp-start'), stop: $('lp-stop'), retry: $('lp-retry'),
  error: $('lp-error'), status: $('lp-status'), state: $('lp-state'),
  canvas: $('lp-canvas'), overlay: $('lp-overlay'), placeholder: $('lp-placeholder'),
  fpsValue: $('lp-metric-fps'), inference: $('lp-metric-inference'), latency: $('lp-metric-latency'), sequence: $('lp-metric-sequence'),
  frameTime: $('lp-frame-time'), summary: $('lp-summary'), modelInfo: $('lp-model-info'),
  save: $('lp-save'), saveError: $('lp-save-error'), saveStatus: $('lp-save-status'),
  candidates: $('lp-candidates'),
  gasCard: $('lp-gas-card'), gasLevel: $('lp-gas-level'), gasTitle: $('lp-gas-title'),
  gasValue: $('lp-gas-value'), gasDetail: $('lp-gas-detail'), gasVisibility: $('lp-gas-visibility'),
  gasPause: $('lp-gas-pause'), gasReset: $('lp-gas-reset'),
  historyRefresh: $('lp-history-refresh'), historyList: $('lp-history-list'), evidence: $('lp-evidence'),
  clock: $('lp-clock'), back: document.querySelector('.lp-back'), context: $('lp-context'),
};

const tracker = createLiveState();
const stabilizer = new CameraBoxStabilizer();
const CANDIDATE_INTERVAL_MS = 260;
let candidateSignature = '';
let candidateRenderedAt = 0;
let pendingStart = false;
let pendingStopId = '';
let stopping = false;
let saving = false;
let pollWanted = false;
let pollInFlight = false;
let pollTimer = 0;
let startAt = 0;
let displayedFrame = null;
let lastStatus = null;
let equipmentReady = false;
let evidenceGeneration = 0;
let ogiConfirm = null;

const gasSim = new GasPlumeSimulation();
let gasEnabled = true;
let gasEmitting = true;
let gasSource = 'platform';
let platformPoint = null;
let lastHazard = null;
let lastSample = null;
let lastCaptureMs = 0;
let gasPollTimer = 0;
let gasPollBusy = false;
let evidenceRecordId = '';

const gasCanvas = document.createElement('canvas');
gasCanvas.width = 128;
gasCanvas.height = 72;
const gasContext = gasCanvas.getContext('2d');
let gasImage = gasContext.createImageData(128, 72);

const LEVEL_RGB = {
  UNKNOWN: [148, 163, 184],
  BELOW: [134, 239, 172],
  FIRST: [251, 191, 36],
  SECOND: [239, 68, 68],
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}
function button(text, id, className = 'lp-button') {
  const node = element('button', className, text);
  node.type = 'button';
  if (id) node.id = id;
  return node;
}
function textMessage(node, text) {
  if (!node) return;
  if (node.textContent !== (text || '')) node.textContent = text || '';
  node.hidden = !text;
}
function number(value, digits = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
}
function at(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false }) : '时间未知';
}
function two(value) { return String(value).padStart(2, '0'); }
function tickClock() {
  const now = new Date();
  const weekday = '日一二三四五六'[now.getDay()];
  dom.clock.textContent = `${now.getFullYear()}/${two(now.getMonth() + 1)}/${two(now.getDate())} 周${weekday} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
}

async function request(path, body, timeout = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(path, {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
      const error = new Error(response.status === 410 ? '所选帧已不在当前帧缓存中。请等待下一张实时画面，再点击留证；未保存其他序号。' :
        response.status === 507 ? '本地证据存储已满（20 条 / 256 MiB），请先备份并整理。实时监测继续，记录不会自动删除。' :
          `请求失败（${response.status}）${detail ? `：${detail.slice(0, 300)}` : '，请检查本地 Java 服务。'}`);
      error.status = response.status;
      throw error;
    }
    if (!data || typeof data !== 'object') throw new Error('本地服务返回了无效数据。');
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('本地服务请求超时，请刷新状态后重试。');
    if (error instanceof TypeError) throw new Error('无法连接本地 Java 服务，请检查启动状态后重试。');
    throw error;
  } finally { clearTimeout(timer); }
}
function decode(item) {
  return new Promise((resolve, reject) => {
    const url = safeJpegUrl(item?.jpeg);
    if (!url) { reject(new Error('帧图像格式无效。')); return; }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('帧图像解码失败，请重试连接。'));
    image.src = url;
  });
}

function drawCandidateBoxes(context, frame) {
  const size = Math.max(12, Math.round(frame.width / 65));
  context.font = `600 ${size}px "Microsoft YaHei", sans-serif`;
  context.lineWidth = Math.max(2, frame.width / 500);
  for (const box of visibleBoxes(frame.boxes)) {
    const [x, y, width, height] = box.box.map((value, index) => value * (index % 2 === 0 ? frame.width : frame.height));
    const tag = Number.isInteger(box.id) ? `#${box.id} ` : '';
    const label = `${tag}${box.text} · 分数 ${number(box.score, 3)}`;
    const color = box.label === 'WELD_AREA' ? '#80e5eb' : box.label === 'POROSITY' ? '#ffcf73' : '#94a3b8';
    context.strokeStyle = color;
    context.setLineDash(box.label === 'GAS_PLUME' ? [7, 5] : []);
    context.strokeRect(x, y, width, height);
    context.setLineDash([]);
    const textWidth = Math.min(frame.width, context.measureText(label).width + 12);
    const textX = Math.max(0, Math.min(x, frame.width - textWidth));
    const textY = Math.max(size + 8, y);
    context.fillStyle = '#07131fea';
    context.fillRect(textX, textY - size - 6, textWidth, size + 8);
    context.fillStyle = color;
    context.fillText(label, textX + 6, textY - 2, textWidth - 10);
  }
}
function paintFrame(canvas, image, frame) {
  if (!Number.isInteger(frame.width) || !Number.isInteger(frame.height) || frame.width <= 0 || frame.height <= 0 ||
    image.naturalWidth !== frame.width || image.naturalHeight !== frame.height) throw new Error('画面尺寸与检测帧不一致，已拒绝叠加。');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  drawCandidateBoxes(context, frame);
}
function findCandidateCount(boxes) {
  return visibleBoxes(boxes).length;
}
function renderCandidates(host, boxes) {
  const list = visibleBoxes(boxes);
  host.replaceChildren();
  if (!list.length) { host.append(element('p', 'lp-help', '本帧无候选区域。未检出不代表安全。')); return; }
  const table = element('table', 'lp-table');
  const head = element('thead');
  const row = element('tr');
  for (const title of ['候选类别', '模型分数', '像素']) row.append(element('th', '', title));
  head.append(row);
  const body = element('tbody');
  for (const box of list.slice(0, 20)) {
    const line = element('tr');
    const name = Number.isInteger(box.id) ? `#${box.id} ${box.text}` : box.text;
    line.append(element('td', '', name), element('td', '', number(box.score, 3)), element('td', '', number(box.pixels)));
    body.append(line);
  }
  table.append(head, body);
  host.append(table, element('p', 'lp-help', `${list.length} 个候选区域${list.length > 20 ? '，表格显示前 20 项' : ''}；分数不是准确率或泄漏概率。`));
}

/** Stable boxes from the tracker in the same wire shape the canvas/list renderers consume. */
function stabilizedFrameBoxes(stable) {
  return stable.map(({ id, box }) => ({
    id, label: box.label, score: box.score, pixels: box.pixels,
    box: [box.x, box.y, box.width, box.height],
  }));
}
function candidateSignatureOf(boxes) {
  return visibleBoxes(boxes).slice(0, 20)
    .map((box) => `${box.id ?? ''}:${box.label}:${box.score.toFixed(3)}:${box.pixels}`).join('|');
}
/**
 * The candidate block re-renders at a calm fixed cadence and only when the tracked
 * set actually changed, so a 15 fps stream cannot make rows flash or resize the panel.
 */
function updateCandidatePanel(boxes) {
  const signature = candidateSignatureOf(boxes);
  if (signature === candidateSignature) return;
  const now = performance.now();
  if (candidateRenderedAt && now - candidateRenderedAt < CANDIDATE_INTERVAL_MS) return;
  candidateSignature = signature;
  candidateRenderedAt = now;
  renderCandidates(dom.candidates, boxes);
}

// ---------- 气体模拟监测 ----------
function platformReading() {
  if (!platformPoint) return null;
  return { ...platformPoint };
}
function scenarioReading(now) {
  if (gasSource === 'missing') return null;
  const value = SCENARIOS[gasSource];
  if (!Number.isFinite(value)) return null;
  return { value, unit: '%LEL', first: GAS_FIRST, second: GAS_SECOND, observedAt: now,
    source: '场景设定值（不写设备）', simulated: true };
}
function currentGasReading(now) {
  if (!gasEnabled) return null;
  if (gasSource === 'platform') return platformReading();
  if (gasSource === 'missing') return null;
  return scenarioReading(now);
}
function paintGasCard(assessment) {
  const level = assessment?.level || 'UNKNOWN';
  const color = assessment?.color || '#94a3b8';
  dom.gasCard.dataset.level = level;
  dom.gasCard.style.setProperty('--gas-color', color);
  dom.gasLevel.textContent = LEVEL_TEXT[level] || LEVEL_TEXT.UNKNOWN;
  dom.gasLevel.style.color = color;
  dom.gasLevel.style.borderColor = color;
  dom.gasTitle.textContent = assessment?.title || '未评估（模拟）';
  if (!gasEnabled) {
    dom.gasValue.textContent = '—';
    dom.gasDetail.textContent = '气体模拟监测已关闭。打开后按所选数据源评估模拟危害等级；该等级不是现场实测浓度。';
    return;
  }
  const reading = assessment?.reading;
  dom.gasValue.textContent = reading ? `${formatGasDecimal(reading.value)} ${reading.unit || ''}` : '—';
  dom.gasDetail.textContent = assessment?.detail || '缺少模拟读数';
}
function refreshHazard() {
  const now = Date.now();
  const reading = currentGasReading(now);
  const assessment = evaluateGasHazard(reading, now);
  lastHazard = assessment;
  paintGasCard(assessment);
  updateGasVisibility();
  if (lastSample) renderGasOverlay(lastSample);
}
function updateGasVisibility() {
  if (!gasEnabled) { dom.gasVisibility.textContent = '模拟可见度 —（已关闭）'; return; }
  if (!lastSample) { dom.gasVisibility.textContent = '模拟可见度 —（等待实时画面）'; return; }
  const sample = lastSample;
  const state = gasEmitting ? '持续释放' : '已暂停释放';
  dom.gasVisibility.textContent = `模拟可见度 ${sample.visibility.toFixed(4)} · 释放点 (${(sample.sourceX * 100).toFixed(0)}%, ${(sample.sourceY * 100).toFixed(0)}%) · ${state}`;
}
function hexToRgb(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [148, 163, 184];
}
function renderGasOverlay(sample) {
  const width = dom.canvas.width;
  const height = dom.canvas.height;
  if (!width || !height || dom.canvas.hidden) return;
  dom.overlay.width = width;
  dom.overlay.height = height;
  const context = dom.overlay.getContext('2d');
  context.clearRect(0, 0, width, height);
  if (!gasEnabled || !sample) return;
  const level = lastHazard?.level || 'UNKNOWN';
  const rgb = LEVEL_RGB[level] || LEVEL_RGB.UNKNOWN;
  const data = gasImage.data;
  for (let i = 0; i < sample.alpha.length; i++) {
    const alpha = sample.alpha[i];
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = Math.min(255, alpha);
  }
  gasContext.putImageData(gasImage, 0, 0);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(gasCanvas, 0, 0, width, height);

  const box = sample.box;
  if (!box) return;
  const style = gasBoxStyle(box, lastHazard);
  const x = box.x * width, y = box.y * height, w = box.w * width, h = box.h * height;
  context.save();
  context.lineWidth = style.alarming ? 3 : 2;
  context.strokeStyle = style.color;
  context.setLineDash(style.uncertain ? [7, 5] : []);
  context.strokeRect(x, y, w, h);
  context.setLineDash([]);
  const edge = Math.min(22, Math.max(12, w * 0.08));
  context.lineWidth = Math.max(3, context.lineWidth + 1);
  for (const [sx, sy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    context.beginPath();
    context.moveTo(sx, sy);
    context.lineTo(sx + dx * edge, sy);
    context.moveTo(sx, sy);
    context.lineTo(sx, sy + dy * edge);
    context.stroke();
  }
  const title = `气体羽流（模拟） · ${style.title} · 模拟可见度 ${box.score.toFixed(4)}`;
  context.font = '600 13px "Microsoft YaHei", sans-serif';
  const textWidth = Math.min(width, context.measureText(title).width + 16);
  const textX = Math.max(0, Math.min(x, width - textWidth));
  const textY = Math.max(22, y - 6);
  context.fillStyle = '#07131fee';
  context.fillRect(textX, textY - 20, textWidth, 22);
  context.strokeStyle = style.color;
  context.lineWidth = 1;
  context.strokeRect(textX, textY - 20, textWidth, 22);
  context.fillStyle = style.color;
  context.fillText(title, textX + 8, textY - 4, textWidth - 16);
  context.restore();

  const sx = sample.sourceX * width, sy = sample.sourceY * height;
  context.save();
  context.strokeStyle = '#e2e8f0';
  context.lineWidth = 2;
  context.setLineDash([3, 3]);
  context.beginPath();
  context.arc(sx, sy, 8, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}
function startGasPoll() {
  clearInterval(gasPollTimer);
  gasPollTimer = 0;
  if (gasSource !== 'platform' || !gasEnabled) return;
  const load = async () => {
    if (gasPollBusy) return;
    gasPollBusy = true;
    try {
      const response = await fetch('/api/bootstrap', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      const point = data?.collector?.points?.[GAS_TAG];
      const sample = point?.sample, definition = point?.definition;
      if (sample && Number.isFinite(sample.value) && Array.isArray(definition?.alarm) && definition.alarm.length >= 2) {
        platformPoint = {
          value: sample.value,
          unit: sample.unit || definition.unit || '%LEL',
          first: definition.alarm[0],
          second: definition.alarm[1],
          observedAt: Number.isFinite(sample.observedAt) ? sample.observedAt : null,
          source: `${GAS_TAG} ${definition.name || '一级生产区可燃气体'}（平台模拟）`,
          simulated: true,
        };
      } else {
        platformPoint = null;
      }
    } catch {
      platformPoint = null;
    } finally {
      gasPollBusy = false;
      refreshHazard();
    }
  };
  load();
  gasPollTimer = setInterval(load, 2500);
}

// ---------- 状态与控件 ----------
function setState(label, kind = 'idle') {
  if (dom.state.textContent !== label) dom.state.textContent = label;
  dom.state.dataset.state = kind;
}
function failPage(error) {
  textMessage(dom.status,'监测未运行，请按错误提示处理后重试。');
  pollWanted = false;
  tracker.phase = 'error';
  clearVisual('连接失败 / 无有效实时画面');
  setState('连接异常，画面已清空', 'error');
  textMessage(dom.error, error?.message || String(error));
}
function schedulePoll(delay = 0) {
  clearTimeout(pollTimer);
  if (pollWanted && tracker.sessionId) pollTimer = setTimeout(poll, delay);
}
function updateControls() {
  const locked = pendingStart || Boolean(tracker.sessionId) || Boolean(pendingStopId);
  [dom.camera, dom.model, dom.fps, ogiConfirm].forEach((item) => { if (item) item.disabled = locked; });
  dom.equipment.disabled = locked || !equipmentReady;
  dom.start.disabled = locked || !equipmentReady;
  dom.stop.disabled = stopping || (!locked && !pendingStart);
  dom.stop.textContent = stopping ? '正在停止…' : pendingStart && !tracker.sessionId ? '取消启动' : pendingStopId ? '重试停止' : '停止';
  dom.save.disabled = saving || tracker.displayedSequence < 0 || !tracker.sessionId || isFrameStale(tracker, Date.now());
  dom.save.textContent = saving ? '正在保存指定帧…' : '保存当前显示帧为证据';
  dom.gasPause.disabled = !gasEnabled;
  dom.gasReset.disabled = !gasEnabled;
  dom.gasSource.disabled = !gasEnabled;
}
function clearVisual(reason = '尚无实时画面') {
  const context = dom.canvas.getContext('2d');
  context.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
  dom.canvas.hidden = true;
  dom.overlay.getContext('2d').clearRect(0, 0, dom.overlay.width, dom.overlay.height);
  displayedFrame = null;
  tracker.displayedSequence = -1;
  tracker.displayedAt = 0;
  lastSample = null;
  lastCaptureMs = 0;
  stabilizer.reset();
  candidateSignature = '';
  candidateRenderedAt = 0;
  dom.placeholder.replaceChildren(element('strong', '', reason),
    element('span', '', '停止、连接失败或画面过期时清空画面与候选，不保留冻结图冒充实时。'));
  dom.placeholder.hidden = false;
  dom.candidates.replaceChildren(element('p', 'lp-help', '无当前有效帧，候选标注已清空。'));
  for (const value of [dom.fpsValue, dom.inference, dom.latency, dom.sequence]) value.textContent = '—';
  dom.frameTime.textContent = '尚无当前有效帧时间';
  updateGasVisibility();
  updateControls();
}
function displayFrame(item) {
  return decode(item).then((image) => {
    paintFrame(dom.canvas, image, item);
    dom.canvas.hidden = false;
    dom.placeholder.hidden = true;
    displayedFrame = item;
    tracker.displayedSequence = item.sequence;
    tracker.displayedAt = Math.min(Date.parse(item.captured_at), tracker.receivedAt);
    return item;
  });
}

// ---------- 摄像头会话 ----------
async function poll() {
  if (pollInFlight || !pollWanted || !tracker.sessionId) return;
  pollInFlight = true;
  const generation = tracker.generation;
  const sessionId = tracker.sessionId;
  const began = performance.now();
  try {
    const data = await request(framePath(sessionId, tracker.lastSequence), undefined, 10000);
    if (generation !== tracker.generation || sessionId !== tracker.sessionId) return;
    const status = data.status;
    if (!status || typeof status.state !== 'string') throw new Error('实时状态格式无效。');
    if (status.state === 'stopped' && (!status.sessionId || status.sessionId === sessionId)) {
      pollWanted = false;
      cancelSession(tracker);
      clearVisual('会话已停止，摄像头已释放');
      setState('已停止');
      return;
    }
    if (status.sessionId !== sessionId) throw new Error('会话身份已改变，未接入其他来源。请刷新状态后重新开始。');
    lastStatus = status;
    dom.summary.textContent = `本会话累计接收 ${number(status.receivedFrames)} 帧 · 含候选 ${number(status.summary?.detectionFrames)} 帧 · 候选累计 ${number(status.summary?.boxesSeen)} 次（跨帧可重复计数，不代表独立缺陷数量）`;
    if (status.state === 'error') throw new Error(status.error || '摄像头或研究模型发生错误。');
    tracker.phase = status.state;
    if (acceptFrame(tracker, generation, sessionId, data.frame, Date.now())) {
      const item = data.frame;
      const image = await decode(item);
      if (!canRender(tracker, generation, sessionId, item, Date.now())) return;
      const stableBoxes = stabilizedFrameBoxes(stabilizer.update(item.sequence, Date.parse(item.captured_at), item.boxes));
      paintFrame(dom.canvas, image, { ...item, boxes: stableBoxes });
      tracker.displayedSequence = item.sequence;
      tracker.displayedAt = Math.min(Date.parse(item.captured_at), tracker.receivedAt);
      displayedFrame = item;
      dom.canvas.hidden = false;
      dom.placeholder.hidden = true;
      dom.fpsValue.textContent = `${number(status.effectiveFps, 1)} fps`;
      dom.inference.textContent = `${number(item.inference_ms, 1)} ms`;
      dom.latency.textContent = `${number(Math.max(0, Date.now() - Date.parse(item.captured_at)))} ms`;
      dom.sequence.textContent = String(item.sequence);
      dom.frameTime.textContent = `采集时间 ${at(item.captured_at)} · 原始 ${item.source_width} × ${item.source_height} · 显示 ${item.width} × ${item.height}`;
      dom.modelInfo.textContent = `${MODEL_NAMES[item.model] || '未知模式'}${item.research ? ' · 研究结果需人工复核' : ''} · SHA-256 ${item.model_sha256 || '仅预览，无模型'} · 本帧与标注序号一致`;
      updateCandidatePanel(stableBoxes);
      setState(item.model === 'PREVIEW' ? '实时预览 · 无识别' : '实时研究标注', 'live');
      textMessage(dom.error, '');
      updateControls();
      if (gasEnabled) {
        const capturedMs = Date.parse(item.captured_at);
        const dt = lastCaptureMs > 0 && Number.isFinite(capturedMs)
          ? Math.min(0.25, Math.max(0.001, (capturedMs - lastCaptureMs) / 1000)) : 0.02;
        lastCaptureMs = Number.isFinite(capturedMs) ? capturedMs : lastCaptureMs;
        lastSample = gasSim.step(dt);
        renderGasOverlay(lastSample);
        updateGasVisibility();
      }
    } else if (tracker.displayedSequence < 0 && status.state === 'starting') {
      setState('正在启动 · 等待首帧', 'starting');
    }
  } catch (error) {
    if (generation === tracker.generation && sessionId === tracker.sessionId) failPage(error);
  } finally {
    pollInFlight = false;
    if (pollWanted && tracker.sessionId) schedulePoll(Math.max(20, 1000 / Number(dom.fps.value) - (performance.now() - began)));
  }
}
async function startSession() {
  if (pendingStart || tracker.sessionId || pendingStopId) return;
  const settings = {
    camera: Number(dom.camera.value), model: dom.model.value, equipmentId: dom.equipment.value,
    fps: Number(dom.fps.value), ogiConfirmed: Boolean(ogiConfirm?.checked),
  };
  const error = validateStart(settings);
  if (error) { textMessage(dom.error, error); return; }
  const generation = beginStart(tracker);
  pendingStart = true;
  startAt = Date.now();
  clearVisual('正在开启 USB 摄像头…');
  setState('正在启动 · 等待首帧', 'starting');
  textMessage(dom.error, '');
  textMessage(dom.status, '正在申请本机 USB 会话，首帧最长等待 20 秒。');
  textMessage(dom.saveStatus, '');
  textMessage(dom.saveError, '');
  updateControls();
  try {
    const status = await request(`${API}/start`, settings, 25000);
    if (generation !== tracker.generation) {
      if (typeof status.sessionId === 'string' && status.sessionId) {
        pendingStopId = status.sessionId;
        await request(`${API}/stop`, { sessionId: status.sessionId });
        if (pendingStopId === status.sessionId) pendingStopId = '';
      }
      setState('已停止');
      return;
    }
    if (!adoptSession(tracker, generation, status)) throw new Error(status.error || '服务没有返回有效的本页会话。');
    lastStatus = status;
    pollWanted = true;
    // A new camera generation starts from a clean simulated field so an old plume never looks live.
    gasSim.reset();
    gasSim.setEmitting(true);
    gasEmitting = true;
    lastSample = null;
    lastCaptureMs = 0;
    stabilizer.reset();
    candidateSignature = '';
    candidateRenderedAt = 0;
    dom.gasPause.textContent = '暂停释放';
    textMessage(dom.status, '实时帧仅保留最新画面，不排队、不逐帧保存；气体模拟为可视化模拟，不是真实气体检测。');
    schedulePoll();
  } catch (error) {
    if (generation === tracker.generation) {
      failPage(error);
      if (error.status === 409) await refreshStatus();
    } else if (pendingStopId) textMessage(dom.error, `取消启动后的停止请求未确认：${error.message}，请重试停止。`);
  } finally {
    pendingStart = false;
    if (generation !== tracker.generation && !pendingStopId && !tracker.sessionId) setState('已停止');
    updateControls();
  }
}
async function stopOwned(beacon = false) {
  pollWanted = false;
  clearTimeout(pollTimer);
  const sessionId = cancelSession(tracker) || pendingStopId;
  clearVisual(pendingStart && !sessionId ? '正在取消启动，等待释放会话…' : '已停止显示');
  setState(pendingStart && !sessionId ? '正在取消启动…' : sessionId ? '正在停止 · 已清空显示' : '已停止');
  textMessage(dom.status, '');
  if (!sessionId) { updateControls(); return; }
  pendingStopId = sessionId;
  if (beacon) {
    const payload = new Blob([JSON.stringify({ sessionId })], { type: 'application/json' });
    const queued = navigator.sendBeacon?.(`${API}/stop`, payload);
    if (!queued) fetch(`${API}/stop`, { method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) }).catch(() => {});
    return;
  }
  stopping = true;
  updateControls();
  try {
    await request(`${API}/stop`, { sessionId });
    if (pendingStopId === sessionId) pendingStopId = '';
    setState('已停止');
    textMessage(dom.error, '');
    textMessage(dom.status, '本页会话已停止，USB 摄像头已释放。');
  } catch (error) {
    setState('停止未确认 · 已清空显示', 'error');
    textMessage(dom.error, `停止请求未确认：${error.message} 可点击“重试停止”；不会停止其他会话。`);
  } finally {
    stopping = false;
    updateControls();
  }
}
async function refreshStatus() {
  dom.retry.disabled = true;
  textMessage(dom.error, '');
  try {
    const status = await request(`${API}/status`);
    if (tracker.sessionId) {
      if (status.sessionId === tracker.sessionId && ['starting', 'running'].includes(status.state)) {
        lastStatus = status;
        tracker.phase = status.state;
        pollWanted = true;
        schedulePoll();
      } else if (status.state === 'stopped') {
        cancelSession(tracker);
        pendingStopId = '';
        clearVisual('会话已停止');
        setState('已停止');
      } else failPage(new Error(status.error || '当前会话不可继续，请先停止后重开。'));
    } else {
      if (pendingStopId && (status.state === 'stopped' || status.sessionId !== pendingStopId)) pendingStopId = '';
      const passiveActive = ['starting', 'running'].includes(status.state);
      if (passiveActive) {
        clearVisual('另一个页面的 USB 会话正在使用摄像头');
        setState('其他会话运行中', 'external');
        textMessage(dom.status, `已存在会话：摄像头 ${status.camera} · 设备 ${status.equipmentId || '未知'} · ${status.model || '未知模式'}。请在发起页面停止后刷新；本页不自动加入或停止该来源。`);
      } else {
        setState(status.state === 'error' ? '后台会话异常' : '已停止', status.state === 'error' ? 'error' : 'idle');
        textMessage(dom.status, status.state === 'error' ? status.error || '后台会话已异常结束，可重新开始。' : '摄像头空闲。点击开始才会启用采集。');
      }
    }
  } catch (error) { failPage(error); }
  finally { dom.retry.disabled = false; updateControls(); }
}

// ---------- 留证与人工复核 ----------
async function saveFrame() {
  if (saving || tracker.displayedSequence < 0 || !tracker.sessionId || !displayedFrame || isFrameStale(tracker, Date.now())) return;
  const sessionId = tracker.sessionId;
  const sequence = tracker.displayedSequence;
  saving = true;
  updateControls();
  textMessage(dom.saveError, '');
  textMessage(dom.saveStatus, '');
  try {
    const record = await request(`${API}/save`, { sessionId, sequence });
    textMessage(dom.saveStatus, `已保存显示序号 ${sequence} 为历史证据（${record.id || '已记录'}），待人工复核；证据保存原始模型候选（显示层经稳定性平滑），气体模拟图层不写入证据，实时监测继续。`);
    await loadHistory();
  } catch (error) { textMessage(dom.saveError, error.message); }
  finally { saving = false; updateControls(); }
}
async function loadHistory() {
  dom.historyRefresh.disabled = true;
  textMessage(dom.saveError, '');
  try {
    const data = await request(`${API}/records`);
    if (!Array.isArray(data.records)) throw new Error('历史证据格式无效。');
    dom.historyList.replaceChildren();
    if (!data.records.length) dom.historyList.append(element('p', 'lp-help', '暂无已保存的证据帧。'));
    for (const record of data.records) {
      const item = button('', '', 'lp-record');
      item.dataset.recordId = String(record.id);
      item.append(element('strong', '', `${record.equipmentId || '设备未知'} · 序号 ${record.sequence ?? '—'}`),
        element('span', '', at(record.capturedAt || record.captured_at || record.createdAt)),
        element('span', '', `历史证据 · ${REVIEWS[record.review?.status] || REVIEWS.pending}`));
      item.addEventListener('click', () => openEvidence(record.id));
      dom.historyList.append(item);
    }
  } catch (error) { textMessage(dom.saveError, error.message); }
  finally { dom.historyRefresh.disabled = false; }
}
async function openEvidence(id, notice = '') {
  const generation = ++evidenceGeneration;
  evidenceRecordId = id;
  try {
    const record = await request(`${API}/records/${encodeURIComponent(id)}`);
    const image = await decode(record);
    if (generation !== evidenceGeneration) return;
    dom.evidence.replaceChildren();
    dom.evidence.append(element('strong', 'lp-evidence-label', '历史证据 · 静态留证帧，非实时画面，框为原始模型候选（未经显示平滑），不含气体模拟图层'),
      element('p', 'lp-help', `${record.equipmentId || '设备未知'} · 序号 ${record.sequence ?? '—'} · ${at(record.capturedAt || record.captured_at || record.createdAt)}`));
    const picture = element('canvas', 'lp-evidence-canvas');
    picture.setAttribute('role', 'img');
    picture.setAttribute('aria-label', '所选历史证据帧及其同帧研究标注');
    paintFrameFromRecord(picture, image, record);
    dom.evidence.append(picture, element('p', 'lp-help', `${MODEL_NAMES[record.model] || record.model || '研究模式'} · SHA-256 ${record.model_sha256 || record.modelSha256 || '仅预览'}`));
    const table = element('div');
    renderCandidates(table, record.boxes);
    dom.evidence.append(table);
    const form = element('form', 'lp-review');
    const status = selectElement('lp-review-state', Object.entries(REVIEWS),
      Object.hasOwn(REVIEWS, record.review?.status) ? record.review.status : 'pending');
    const note = element('textarea');
    note.id = 'lp-review-note';
    note.rows = 3;
    note.maxLength = 1000;
    note.value = typeof record.review?.note === 'string' ? record.review.note : '';
    const submit = button('保存人工复核', 'lp-review-save', 'lp-button lp-primary');
    submit.type = 'submit';
    const error = element('p', 'lp-error lp-message');
    error.hidden = true;
    const saved = element('p', 'lp-message');
    saved.hidden = true;
    if (notice) textMessage(saved, notice);
    form.append(field('历史证据复核状态', status), field('复核备注（最多 1000 字符）', note),
      element('p', 'lp-help', '确认仅记录对研究候选的人工判断，不代表准确率验收或安全结论，不产生报警或工单。'), submit, error, saved);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const invalid = reviewNoteError(note.value);
      if (invalid) { textMessage(error, invalid); return; }
      submit.disabled = true;
      textMessage(error, '');
      textMessage(saved, '');
      try {
        await request(`${API}/records/${encodeURIComponent(id)}/review`, { status: status.value, note: note.value.trim() });
        await loadHistory();
        await openEvidence(id, '历史证据人工复核已保存。');
      } catch (cause) { textMessage(error, cause.message); }
      finally { submit.disabled = false; }
    });
    dom.evidence.append(form);
    if (record.review?.status === 'confirmed' && record.equipmentId) {
      const promote = button('转异常复核（携带设备与证据）', 'lp-promote', 'lp-button lp-wide');
      promote.type = 'button';
      promote.addEventListener('click', () => {
        navigatePlatform(`index.html#/vision/${encodeURIComponent(record.id)}`);
      });
      dom.evidence.append(element('p', 'lp-help', '打开完整证据复核页，核对图片、设备和人工意见后，再确认创建异常事件。'), promote);
    }
  } catch (error) { if (generation === evidenceGeneration) textMessage(dom.saveError, error.message); }
}
function paintFrameFromRecord(canvas, image, record) {
  canvas.width = record.width;
  canvas.height = record.height;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const size = Math.max(12, Math.round(record.width / 65));
  context.font = `600 ${size}px "Microsoft YaHei", sans-serif`;
  context.lineWidth = Math.max(2, record.width / 500);
  for (const box of visibleBoxes(record.boxes)) {
    const [x, y, width, height] = box.box.map((value, index) => value * (index % 2 === 0 ? record.width : record.height));
    const color = box.label === 'WELD_AREA' ? '#80e5eb' : box.label === 'POROSITY' ? '#ffcf73' : '#94a3b8';
    context.strokeStyle = color;
    context.strokeRect(x, y, width, height);
    const label = `${box.text} · 分数 ${number(box.score, 3)}`;
    const textWidth = Math.min(record.width, context.measureText(label).width + 12);
    const textX = Math.max(0, Math.min(x, record.width - textWidth));
    const textY = Math.max(size + 8, y);
    context.fillStyle = '#07131fea';
    context.fillRect(textX, textY - size - 6, textWidth, size + 8);
    context.fillStyle = color;
    context.fillText(label, textX + 6, textY - 2, textWidth - 10);
  }
}

// ---------- 表单辅助 / 设备台账 ----------
function field(labelText, input) {
  const wrapper = element('div', 'lp-field');
  const label = element('label', '', labelText);
  label.htmlFor = input.id;
  wrapper.append(label, input);
  return wrapper;
}
function selectElement(id, entries, selected) {
  const select = element('select');
  select.id = id;
  for (const [value, label] of entries) {
    const option = element('option', '', label);
    option.value = String(value);
    select.append(option);
  }
  if (selected !== undefined) select.value = String(selected);
  return select;
}
async function loadEquipment() {
  try {
    const data = await request('/assets/project-data.json');
    if (!Array.isArray(data.devices) || !data.devices.length) throw new Error('完整设备台账为空或无效。');
    dom.equipment.replaceChildren();
    for (const device of data.devices) {
      if (typeof device?.id !== 'string') continue;
      const option = element('option', '', `${device.id} · ${device.name || ''}`);
      option.value = device.id;
      dom.equipment.append(option);
    }
    equipmentReady = dom.equipment.options.length > 0;
    const preferred = INCOMING_EQUIPMENT && [...dom.equipment.options].some((item) => item.value === INCOMING_EQUIPMENT)
      ? INCOMING_EQUIPMENT : 'P-109A';
    if ([...dom.equipment.options].some((item) => item.value === preferred)) dom.equipment.value = preferred;
  } catch (error) {
    equipmentReady = false;
    textMessage(dom.error, `设备台账加载失败：${error.message} 请刷新页面重试。`);
  }
  updateControls();
}
function installOgiConfirmation() {
  if (ogiConfirm) return;
  const wrapper = element('label', 'lp-confirm');
  wrapper.id = 'lp-ogi-wrap';
  wrapper.hidden = true;
  ogiConfirm = element('input');
  ogiConfirm.id = 'lp-ogi-confirmation';
  ogiConfirm.type = 'checkbox';
  wrapper.append(ogiConfirm, element('span', '', '我确认已连接专用 OGI 气体成像设备，当前输入不是普通 RGB / 普通热像画面。'));
  const modelField = dom.model.closest('.lp-field');
  if (modelField) modelField.after(wrapper);
  dom.model.addEventListener('change', () => {
    wrapper.hidden = dom.model.value !== 'ogi';
    ogiConfirm.checked = false;
  });
}

// ---------- 事件绑定 ----------
function bindEvents() {
  dom.start.addEventListener('click', startSession);
  dom.stop.addEventListener('click', () => stopOwned());
  dom.retry.addEventListener('click', refreshStatus);
  dom.save.addEventListener('click', saveFrame);
  dom.historyRefresh.addEventListener('click', loadHistory);
  dom.gasSource.addEventListener('change', () => {
    gasSource = dom.gasSource.value;
    startGasPoll();
    refreshHazard();
    updateControls();
  });
  dom.gasEnabled.addEventListener('change', () => {
    gasEnabled = dom.gasEnabled.checked;
    if (gasEnabled) {
      if (gasSource === 'platform') startGasPoll();
      textMessage(dom.status, '气体模拟监测已开启（模拟，不是真实气体检测）。');
    } else {
      clearInterval(gasPollTimer);
      gasPollTimer = 0;
      textMessage(dom.status, '气体模拟监测已关闭；摄像头与模型监测不受影响。');
    }
    dom.overlay.getContext('2d').clearRect(0, 0, dom.overlay.width, dom.overlay.height);
    refreshHazard();
    updateControls();
  });
  dom.gasPause.addEventListener('click', () => {
    gasEmitting = !gasEmitting;
    gasSim.setEmitting(gasEmitting);
    dom.gasPause.textContent = gasEmitting ? '暂停释放' : '继续释放';
    updateGasVisibility();
  });
  dom.gasReset.addEventListener('click', () => {
    gasSim.reset();
    lastSample = gasSim.step(0);
    renderGasOverlay(lastSample);
    updateGasVisibility();
    textMessage(dom.status, '气体扩散模拟已重置，释放点保留；点击画面可重新设置释放点。');
  });
  dom.overlay.addEventListener('click', (event) => {
    if (!tracker.sessionId || dom.canvas.hidden) {
      textMessage(dom.status, '请先开启 USB 摄像头实时画面，再点击画面设置气体模拟释放点。');
      return;
    }
    const rect = dom.overlay.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(0.95, Math.max(0.05, (event.clientX - rect.left) / rect.width));
    const y = Math.min(0.95, Math.max(0.05, (event.clientY - rect.top) / rect.height));
    gasSim.setSource(x, y);
    lastSample = gasSim.step(0);
    renderGasOverlay(lastSample);
    updateGasVisibility();
    if (!gasEnabled) textMessage(dom.status, '已设置模拟释放点，但气体模拟监测当前为关闭状态。');
  });
  const checkStale = () => {
    if (!tracker.sessionId) return;
    if (isFrameStale(tracker, Date.now())) {
      clearVisual('无新画面 / 已过期');
      setState('无新画面 / 已过期', 'stale');
    } else if (tracker.displayedSequence < 0 && tracker.phase === 'running' && Date.now() - startAt >= 4000) {
      clearVisual('无新画面 / 已过期');
      setState('无新画面 / 已过期', 'stale');
    }
  };
  setInterval(checkStale, 250);
  window.addEventListener('pagehide', () => stopOwned(true));
  window.addEventListener('platform-workspace-visibility', () => {
    if (document.documentElement.classList.contains('platform-workspace-covered')) stopOwned(true);
  });
  window.addEventListener('beforeunload', () => stopOwned(true));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (pollWanted) schedulePoll();
      if (gasSource === 'platform' && gasEnabled) startGasPoll();
    }
  });
}

function applyPageContext() {
  const nav = document.querySelector('.tank-workspace-nav');
  if (nav) nav.innerHTML = workspaceView({ page: 'live' }, { prefix: './index.html' }).links;
  if (RETURN_TARGET && dom.back) {
    dom.back.href = RETURN_TARGET;
    try {
      const target = new URL(RETURN_TARGET, location.href);
      if (target.pathname.endsWith('/tank-camera.html')) dom.back.textContent = '返回罐壁巡检';
      else if (target.pathname.endsWith('/mani.html')) dom.back.textContent = '返回厂区巡检';
      else if (target.hash && target.hash !== '#/dashboard' && target.hash !== '#') dom.back.textContent = '返回来源页面';
    } catch {}
  }
  if (INCOMING_EQUIPMENT && dom.context) {
    dom.context.textContent = `来源设备 ${INCOMING_EQUIPMENT} · 返回将回到对应设备页面`;
    dom.context.hidden = false;
  }
}

function main() {
  tickClock();
  setInterval(tickClock, 1000);
  gasImage = gasContext.createImageData(128, 72);
  applyPageContext();
  installOgiConfirmation();
  bindEvents();
  loadEquipment();
  loadHistory().then(()=>{const id=PAGE_PARAMS.get('evidenceId');if(id&&/^[0-9a-f-]{36}$/.test(id))return openEvidence(id);}).catch(error=>textMessage(dom.saveError,error.message));
  refreshStatus();
  refreshHazard();
  startGasPoll();
  setInterval(refreshHazard, 500);
  updateControls();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main, { once: true });
  else main();
}

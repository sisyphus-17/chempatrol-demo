import { jpegFrames } from './tank-mjpeg.js';
import { workspaceView } from './workspace-navigation.js';
import { lastTankRecording, startTankRecording } from './tank-recording.js';
import { reviewIsCurrent, reviewRegion, signature, updateTracks } from './tank-live-tracks.js';
import { DISPLAY_DEADLINE_MS, MAX_REVIEW_DELAY_MS, ReviewTimeline } from './tank-review-timeline.js';
import { initTankMotor } from './tank-motor.js';

const $ = id => document.getElementById('tank-' + id);
const captureCanvas = document.createElement('canvas');
const mirror = $('mirror');
const mirrorOverlay = $('mirror-overlay');
const liveReviewStatus = $('live-review-status');
const yoloStatus = $('yolo-status');
const delayStatus = $('review-delay');
const replayStage = $('replay-stage');
const result = $('result');
const list = $('detections');
const input = $('host');
const sourceSelect = $('source');
document.querySelector('.tank-workspace-nav').innerHTML =
  workspaceView({page: 'tank-camera'}, {prefix: './index.html'}).links;
{
  const from = new URLSearchParams(location.search).get('from') || '';
  const backEl = document.querySelector('.lp-back');
  if (backEl && from) {
    try {
      const target = new URL(from, location.href);
      if (target.origin === location.origin && /\/(index|live|mani)\.html$/.test(target.pathname)) {
        backEl.href = target.href;
        if (target.pathname.endsWith('/live.html')) backEl.textContent = '返回 AI 实时监测';
        else if (target.pathname.endsWith('/mani.html')) backEl.textContent = '返回厂区巡检';
        else if (target.hash && target.hash !== '#/dashboard' && target.hash !== '#') backEl.textContent = '返回来源页面';
      }
    } catch {}
  }
}
const serviceHost = location.hostname && location.hostname.includes(':') ? `[${location.hostname}]` : (location.hostname || '127.0.0.1');
const XIAO_BRIDGE = `http://${serviceHost}:81`;
const motor = initTankMotor(XIAO_BRIDGE);
const YOLO = 'YOLO11s_LOCAL_ONNX_6';
const QWEN = 'Qwen3-VL-2B';
const QWEN_API = '/api/vision/qwen3-vl-2b';
const QWEN_LIVE = 'QWEN3_VL_2B_LOCAL_LIVE';
const QWEN_MANUAL = 'QWEN3_VL_2B_LOCAL_MANUAL';
const REVIEW_MAX_SIDE = 512;
const REVIEW_MAX_BYTES = 256 * 1024;
const MANUAL_REVIEW_TIMEOUT_MS = 180000;
const LIVE_REVIEW_TIMEOUT_MS = 12500;
const SAMPLE_MS = 90;
const REVIEW_CACHE_MS = 45000;
const MIN_REVIEW_TIME_MS = 350;
const MAX_QUEUED_REVIEWS = 6;
const REVIEW_VERDICTS = new Set(['match', 'no_match', 'uncertain']);
const REVIEW_MATCH_LABEL = 'Qwen 支持 · 待人工复核';
const names = {
  BULGE: '鼓包', CRACK: '裂纹', FROST: '结霜', INDICATOR: '指示灯状态',
  CORROSION: '锈蚀', LIQUID_LEAK: '可见液体泄漏',
};
const colors = {
  BULGE: '#fbbf24', CRACK: '#ff8199', FROST: '#67e8f9', INDICATOR: '#86efac',
  CORROSION: '#fb923c', LIQUID_LEAK: '#c4b5fd',
};
let camera;
let photo;
let snapshot;
let job;
let liveRecording;
let canReview = false;
let canWarmLiveReview = false;
let canLiveReview = false;
let reviewClasses = new Set();
let reviewAvailability = '正在检查模型状态';
const singleFramePanel = $('file').closest('details');
const singleFrameWarmup = { nextWarmup: 0 };
let availabilityTimer;
let checkingAvailability = false;

function badge(element, code, label) {
  element.dataset.state = code;
  element.textContent = label;
}
function state(code, label) {
  badge($('connection'), code, label);
  motor.show(sourceSelect.value, code === 'live', camera?.host);
}
function reviewState(code, label, detail) {
  badge($('review-state'), code, label);
  $('inference').textContent = detail;
  $('inference').hidden = !detail;
}
function updateLiveReviewBadge() {
  if (job || replayStage.dataset.view !== 'live') return;
  const code = !camera?.sequence ? 'idle' : mirror.hidden ? 'starting' : 'live';
  const label = !camera?.sequence ? '待连接' : mirror.hidden ? '等待复核结果' : '连续复核';
  const indicator = $('review-state');
  if (indicator.dataset.state !== code || indicator.textContent !== label) badge(indicator, code, label);
}
function cameraError(text) {
  $('camera-error').textContent = text;
  $('camera-error').hidden = !text;
}
function updateButtons() {
  motor.show(sourceSelect.value, $('connection').dataset.state === 'live', camera?.host);
  const unavailable = Boolean(camera || job);
  $('connect').disabled = unavailable;
  sourceSelect.disabled = unavailable;
  $('address-field').hidden = sourceSelect.value !== 'network';
  $('hotspot-help').hidden = sourceSelect.value !== 'hotspot' || Boolean(camera);
  $('connect').textContent = sourceSelect.value === 'hotspot' ? '配网并连接' : '连接摄像头';
  $('connect').hidden = Boolean(camera);
  $('stop').hidden = !camera;
  $('stop').disabled = !camera;
  $('stop').textContent = camera && !camera.sequence ? '取消连接' : '断开摄像头';
  input.disabled = Boolean(camera);
  $('file').disabled = Boolean(camera || job);
  const busy = Boolean(job || liveRecording);
  $('snapshot').disabled = busy || !(camera?.presented || photo);
  $('review').disabled = busy || !snapshot?.coarse || !canReview;
  $('start-recording').disabled = busy || !camera?.sequence;
  $('start-recording').hidden = Boolean(liveRecording);
  $('finish-recording').hidden = !liveRecording;
}
function stopCamera(error = '') {
  const session = camera;
  camera = null;
  if (session) {
    finishRecording();
    session.controller.abort();
    clearTimeout(session.watchdog);
    clearTimeout(session.displayTimer);
    session.displayAnimations?.forEach(animation => animation.cancel());
    session.stream?.getTracks().forEach(track => track.stop());
    if (session.video) {
      session.video.pause();
      session.video.srcObject = null;
    }
  }
  clearDelayedView();
  $('frame').textContent = '';
  yoloStatus.dataset.samples = '0';
  liveReviewStatus.textContent = '等待摄像头';
  state(error ? 'error' : 'idle', error ? '连接中断' : '未连接');
  cameraError(error);
  updateLiveReviewBadge();
  updateButtons();
}
function startSession() {
  const session = {
    controller: new AbortController(), sequence: 0, samples: 0, nextSample: 0,
    tracks: [], sampleCanvas: document.createElement('canvas'), nextReview: 0,
    timeline: new ReviewTimeline(), nextWarmup: 0, reviewQueue: new Map(),
  };
  photo = null;
  snapshot = null;
  $('file').value = '';
  $('file-name').textContent = '';
  $('file-name').hidden = true;
  camera = session;
  showReviewView('live');
  cameraError('');
  state('starting', '正在连接');
  prepareReviewWorker(session);
  void pollAvailability();
  updateButtons();
  return session;
}
function clearDelayedView() {
  mirror.hidden = true;
  delete mirror.dataset.sequence;
  delete mirror.dataset.capturedAt;
  delete mirror.dataset.presentedAt;
  delete mirror.dataset.delayMs;
  delete mirror.dataset.screenDigest;
  resetOverlay(mirrorOverlay);
  delayStatus.hidden = true;
  yoloStatus.textContent = camera?.sequence ? 'YOLO 初筛中' : '连接后自动初筛';
  liveReviewStatus.textContent = camera?.sequence ? QWEN + ' · ' + reviewAvailability : '等待摄像头';
  const onDelay = replayStage.dataset.view === 'live';
  const empty = $('result-empty');
  empty.hidden = !onDelay;
  empty.textContent = camera?.sequence ? '等待已完成复核的画面' : '连接摄像头查看复核画面';
  updateLiveReviewBadge();
}

function showDelay(frame, now) {
  const lag = now - frame.at;
  mirror.dataset.delayMs = String(Math.round(lag));
  const text = '第 ' + frame.sequence + ' 帧 · 显示延时 ' + (lag / 1000).toFixed(2) + ' 秒';
  if (delayStatus.textContent !== text) delayStatus.textContent = text;
  delayStatus.hidden = false;
  updateLiveReviewBadge();
}

function renderDelayedView(session) {
  if (camera !== session || replayStage.dataset.view !== 'live') return;
  const now = performance.now();
  if (session.presented && now - session.presented.at >= DISPLAY_DEADLINE_MS) {
    session.presented = null;
    clearDelayedView();
    updateButtons();
  }
  // Wake even when the camera stops sending or the detector stops responding.
  clearTimeout(session.displayTimer);
  const expiry = session.presented ? session.presented.at + DISPLAY_DEADLINE_MS : Infinity;
  if (Number.isFinite(expiry)) {
    session.displayTimer = setTimeout(() => renderDelayedView(session), Math.max(1, Math.ceil(expiry - now)));
  }
  if (session.decoding) return;
  for (const frame of session.timeline.eligible(now, session.presented?.sequence ?? 0)) {
    const candidates = completedCandidates(frame, now);
    if (!candidates) continue;
    void presentReviewedFrame(session, frame, candidates);
    return;
  }
}

async function presentReviewedFrame(session, frame, candidates) {
  session.decoding = true;
  const timeline = session.timeline;
  let bitmap;
  try {
    bitmap = await createImageBitmap(frame.jpeg);
    const now = performance.now();
    if (camera !== session || session.timeline !== timeline || replayStage.dataset.view !== 'live' ||
        now - frame.at >= DISPLAY_DEADLINE_MS) return;
    if (mirror.width !== frame.width || mirror.height !== frame.height) {
      mirror.width = frame.width;
      mirror.height = frame.height;
    }
    mirror.getContext('2d', { alpha: false }).drawImage(bitmap, 0, 0);
    renderDelayedOverlay(frame, candidates);
    session.presented = frame;
    mirror.dataset.sequence = String(frame.sequence);
    mirror.dataset.capturedAt = String(frame.at);
    mirror.dataset.presentedAt = String(now);
    mirror.dataset.screenDigest = frame.image.digest;
    mirror.hidden = false;
    // Opacity runs on the compositor even if a busy main thread delays the expiry timer.
    session.displayAnimations ??= [mirror, mirrorOverlay].map(canvas => canvas.animate(
      [{ opacity: 1 }, { opacity: 0 }], { duration: DISPLAY_DEADLINE_MS, easing: 'steps(1, end)', fill: 'forwards' }));
    for (const animation of session.displayAnimations) animation.startTime = frame.at;
    $('result-empty').hidden = true;
    showDelay(frame, now);
    if ($('snapshot').disabled) updateButtons();
  } catch {
    frame.unreadable = true;
  } finally {
    bitmap?.close();
    session.decoding = false;
    renderDelayedView(session);
  }
}

function showReviewView(view) {
  const previousView = replayStage.dataset.view;
  replayStage.dataset.view = view;
  result.hidden = view !== 'snapshot';
  $('sync').hidden = view === 'live';
  list.hidden = view === 'live' || !list.childElementCount;
  if (view !== 'live' || previousView !== 'live' || !camera?.presented) {
    clearDelayedView();
    if (camera) {
      camera.presented = null;
      clearTimeout(camera.displayTimer);
    }
  }
  liveReviewStatus.hidden = view !== 'live';
  yoloStatus.hidden = view !== 'live';
  if (view === 'live') {
    $('inference').hidden = true;
    if (camera) renderDelayedView(camera);
  }
}

function showFrame(session, image, width, height, at, jpegSource) {
  if (camera !== session) return;
  const resized = captureCanvas.width !== width || captureCanvas.height !== height;
  if (resized) {
    captureCanvas.width = width;
    captureCanvas.height = height;
    session.tracks = [];
    session.reviewQueue.clear();
    session.timeline = new ReviewTimeline();
    session.presented = null;
    clearDelayedView();
  }
  captureCanvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0);
  const sequence = ++session.sequence;
  session.currentFrame = { at, sequence, width, height, jpeg: jpegSource };
  if (sequence === 1 || resized) $('frame').textContent = session.device + ' · ' + width + ' × ' + height;
  if (sequence === 1) {
    clearDelayedView();
    state('live', '已连接');
    updateButtons();
    if (session.host) {
      try { localStorage.setItem('tankcam.station.host', session.host); } catch {}
      if (session.xiaoWireless) {
        try { localStorage.setItem('tankcam.xiao.wifi.host', session.host); } catch {}
      }
    }
  }
  if (liveRecording) {
    liveRecording.frame(at);
    updateRecordingClock(at);
  }
  runQueuedReview(session);
  screenLatestFrame(session);
}

function screenLatestFrame(session) {
  const frame = session.currentFrame;
  if (camera !== session || session.yolo || job || document.hidden || replayStage.dataset.view !== 'live' ||
      frame.at < session.nextSample || performance.now() - frame.at >= DISPLAY_DEADLINE_MS) return;
  session.nextSample = frame.at + SAMPLE_MS;
  // As soon as the detector frees up, sample the most recent arrival without building a backlog.
  session.yolo = detectLive(session, frame).finally(() => {
    session.yolo = null;
    screenLatestFrame(session);
  });
}

function recordingStatus(state, text) {
  const element = $('recording-status');
  element.dataset.state = state;
  element.textContent = text;
  element.hidden = !text;
}

function recordingTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 60), total % 60].map(value => String(value).padStart(2, '0')).join(':');
}

function updateRecordingClock(now) {
  const elapsed = $('recording-elapsed');
  const display = recordingTime((now - liveRecording.started) / 1000);
  if (elapsed.textContent !== display) elapsed.textContent = display;
}

function showSavedRecording(saved) {
  const download = $('recording-download');
  download.href = saved.url;
  download.download = saved.name;
  download.hidden = false;
  const duration = saved.seconds !== undefined ? ' · ' + recordingTime(saved.seconds) : '';
  recordingStatus('saved', (saved.partial ? '已保存可用录像片段' : '录像已保存到本机') + duration);
}

function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = '';
}

async function beginRecording() {
  if (!camera?.sequence || job || liveRecording) return;
  showReviewView('live');
  try {
    liveRecording = startTankRecording(captureCanvas);
    window.addEventListener('beforeunload', warnBeforeLeaving);
    $('finish-recording').disabled = false;
    $('recording-elapsed').hidden = false;
    updateRecordingClock(performance.now());
    recordingStatus('recording', '正在录制相机原片');
    updateButtons();
    $('finish-recording').focus();
    showSavedRecording(await liveRecording.done);
  } catch (error) {
    recordingStatus('error', error.message || '录制失败。');
  } finally {
    window.removeEventListener('beforeunload', warnBeforeLeaving);
    liveRecording = null;
    $('recording-elapsed').hidden = true;
    updateButtons();
  }
}

function finishRecording() {
  if (!liveRecording) return;
  liveRecording.stop();
  if ($('recording-status').dataset.state === 'recording') {
    recordingStatus('saving', '正在保存录像');
    $('finish-recording').disabled = true;
  }
}

function armWatchdog(session, attempt) {
  clearTimeout(session.watchdog);
  const remaining = session.currentFrame
    ? Math.max(100, 7000 - (performance.now() - session.currentFrame.at)) : 10000;
  session.watchdog = setTimeout(() => attempt.abort(), remaining);
}
async function wirelessNeighbor(signal) {
  const reply = await fetch(XIAO_BRIDGE + '/wifi-address', {
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  return reply.ok ? (await reply.json()).address : null;
}

async function readXiaoAddress(signal) {
  const reply = await fetch(XIAO_BRIDGE + '/health', {
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!reply.ok) return null;
  const board = await reply.json();
  if (board.sensor !== '0x3660' || board.wifi !== 'CONNECTED' || !board.address ||
      board.address === '0.0.0.0' || board.address.startsWith('127.')) return null;
  return board.address;
}

async function configureXiaoHotspot(session) {
  const signal = session.controller.signal;
  state('starting', '正在启动电脑热点并配置 XIAO');
  const reply = await fetch(XIAO_BRIDGE + '/hotspot', {
    method: 'POST', credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
  });
  const info = await reply.json();
  if (!reply.ok) throw new Error(info.error || '热点配网失败，请检查 USB 数据线。');
  state('starting', '等待 XIAO 加入 ' + info.ssid);
  const deadline = performance.now() + 35000;
  while (!signal.aborted && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    const address = await readXiaoAddress(signal).catch(() => null);
    if (address) return address;
  }
  throw new Error('XIAO 未取得无线地址。请确认电脑热点为 2.4 GHz，保持 USB 连接后重新配网。');
}

async function connectNetworkCamera(usbBridge = false, wifiMode = '') {
  if (camera) return;
  let session = startSession();
  let host = usbBridge ? '127.0.0.1' : (input.value.trim() || input.defaultValue).toLowerCase();
  if (wifiMode) {
    state('starting', '正在查找 XIAO 无线地址');
    try {
      if (wifiMode === 'hotspot') {
        host = await configureXiaoHotspot(session);
        if (camera === session) sourceSelect.value = 'xiao-wifi';
      } else {
        let saved = '';
        try { saved = localStorage.getItem('tankcam.xiao.wifi.host'); } catch {}
        const signal = session.controller.signal;
        host = await wirelessNeighbor(signal).catch(() => null) ||
          await readXiaoAddress(signal).catch(() => null) || saved || host;
      }
    } catch (error) {
      if (camera === session) stopCamera(error instanceof TypeError
        ? '本机配网服务暂不可用，请检查平台启动状态。' : error.message);
      return;
    }
    if (camera !== session) return;
  }
  if (host.length > 253 || !host.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) ||
    (/^[\d.]+$/.test(host) && (host.split('.').length !== 4 ||
      host.split('.').some(part => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)))) {
    stopCamera('请输入摄像头主机名或 IPv4 地址。');
    return;
  }
  if (wifiMode && (host === 'localhost' || host.startsWith('127.'))) {
    stopCamera('请输入相机的局域网地址，或使用电脑热点配网。');
    return;
  }
  if (!usbBridge) input.value = host;
  let retryMs = 350;
  while (camera === session) {
    const base = 'http://' + host + ':81';
    const attempt = new AbortController();
    const options = { cache: 'no-store', credentials: 'omit',
      signal: AbortSignal.any([session.controller.signal, attempt.signal]) };
    session.xiaoWireless = Boolean(wifiMode);
    session.device = usbBridge ? 'OV3660 · USB' : wifiMode ? 'XIAO · Wi-Fi · ' + host : host;
    if (!usbBridge) session.host = host;
    armWatchdog(session, attempt);
    try {
      if (usbBridge) {
        const status = await fetch(base + '/health', options);
        if (!status.ok) throw new Error('Camera unavailable');
        const board = await status.json();
        if (board.sensor !== '0x3660') throw new Error('Unexpected camera sensor');
        if (board.port) session.device += ' · ' + board.port;
      }
      const reply = await fetch(base + '/stream', options);
      if (!reply.ok) throw new Error('Camera stream unavailable');
      for await (const frame of jpegFrames(reply)) {
        if (camera !== session) return;
        const receivedAt = performance.now();
        const jpegSource = new Blob([frame], { type: 'image/jpeg' });
        const bitmap = await createImageBitmap(jpegSource);
        try {
          if (camera !== session) return;
          if (attempt.signal.aborted) break;
          if ($('connection').dataset.state === 'reconnecting') {
            cameraError('');
            state('live', '已连接');
          }
          showFrame(session, bitmap, bitmap.width, bitmap.height, receivedAt, jpegSource);
          retryMs = 350;
          armWatchdog(session, attempt);
        } finally {
          bitmap.close();
        }
      }
    } catch {
      if (camera !== session) return;
    } finally {
      clearTimeout(session.watchdog);
      attempt.abort();
    }
    if (camera !== session) return;
    if (session.currentFrame && performance.now() - session.currentFrame.at >= 7000) {
      // Finish an interrupted recording and discard old detections before starting a new stream.
      stopCamera();
      session = startSession();
    }
    state('reconnecting', '正在重连摄像头');
    cameraError(usbBridge ? '正在等待 OV3660 的 USB 应答。接通后会自动恢复。'
      : '正在等待 ' + host + ' 的视频流。' + (wifiMode
        ? '首次使用可取消连接，再选择“电脑热点配网”。' : '网络恢复后会自动连接。'));
    await new Promise(resolve => setTimeout(resolve, retryMs));
    retryMs = Math.min(retryMs * 2, 4000);
    if (wifiMode && camera === session) {
      const signal = session.controller.signal;
      const discovered = await readXiaoAddress(signal).catch(() => null) ||
        await wirelessNeighbor(signal).catch(() => null);
      if (discovered && camera === session) input.value = host = discovered;
    }
  }
}
async function connectUsbCamera() {
  if (camera) return;
  const session = startSession();
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const usb = devices.find(device => device.kind === 'videoinput' && /USB2\.0 HD UVC WebCam/i.test(device.label));
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 },
        ...(usb ? { deviceId: { exact: usb.deviceId } } : {}),
      },
    });
    if (camera !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    const track = stream.getVideoTracks()[0];
    session.device = track.label;
    track.onended = () => { if (camera === session) stopCamera('USB 摄像头连接已结束。'); };
    session.video = document.createElement('video');
    session.video.muted = true;
    session.video.playsInline = true;
    session.video.srcObject = stream;
    await session.video.play();
    const step = now => {
      if (camera !== session) return;
      const video = session.video;
      if (video.videoWidth) showFrame(session, video, video.videoWidth, video.videoHeight, now);
      video.requestVideoFrameCallback(step);
    };
    session.video.requestVideoFrameCallback(step);
  } catch {
    if (camera === session) stopCamera('不能打开 USB 摄像头。请检查设备权限和占用情况。');
  }
}

function capture(image, width, height) {
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0, canvas.width, canvas.height);
  return jpeg(canvas);
}

function jpeg(canvas, quality = 0.9) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('这张画面无法抓拍。')), 'image/jpeg', quality);
  });
}


function paintBoxes(canvas, boxes) {
  const context = canvas.getContext('2d');
  context.lineWidth = Math.max(2, Math.min(4, canvas.width / 210));
  context.font = '600 14px Microsoft YaHei, sans-serif';
  context.textBaseline = 'middle';
  return boxes.map(candidate => {
    const [x, y, originalWidth, originalHeight] = candidate.box.map((value, index) => value * (index % 2 ? canvas.height : canvas.width));
    const width = Math.min(originalWidth, canvas.width - x);
    const height = Math.min(originalHeight, canvas.height - y);
    const label = names[candidate.class] || candidate.label || '待复核';
    const base = Number.isFinite(candidate.confidence)
      ? label + (candidate.annotation ? ' · YOLO ' : ' ') + (candidate.confidence * 100).toFixed(1) + '%' : label;
    const caption = candidate.annotation ? base + ' · ' + candidate.annotation : base;
    const color = colors[candidate.class] || '#9ee7ec';
    context.strokeStyle = color;
    context.strokeRect(x, y, width, height);
    const textWidth = Math.min(context.measureText(caption).width + 10, canvas.width);
    const left = Math.min(x, canvas.width - textWidth);
    const top = Math.max(0, y - 22);
    context.fillStyle = color;
    context.fillRect(left, top, textWidth, 22);
    context.fillStyle = '#08121b';
    context.fillText(caption, left + 5, top + 11, Math.max(1, textWidth - 10));
    return { caption, color };
  });
}

function showCandidates(labels) {
  list.replaceChildren(...labels.map(({ caption, color }) => {
    const item = document.createElement('li');
    item.style.setProperty('--detection-color', color);
    item.textContent = caption;
    return item;
  }));
  list.hidden = !labels.length;
}
function candidateText(value) {
  return value.detections.length ? value.detections.length + ' 个候选，待复核' : '本帧未检出候选';
}

async function makeImage(blob) {
  const bytes = await blob.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return { blob, bytes, digest: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') };
}

async function waitForReview(job, digest, signal) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(job.jobId) ||
      job.imageSha256 !== digest || job.status !== 'running') {
    throw new Error('复核任务与当前画面不匹配。');
  }
  const started = performance.now();
  let pollDelay = 55;
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, pollDelay));
    signal.throwIfAborted();
    const response = await fetch(QWEN_API + '/' + job.jobId, { signal, cache: 'no-store' });
    const value = await response.json();
    if (!response.ok || value.status === 'error') throw new Error(value.error || '本机复核暂不可用。');
    if (value.jobId !== job.jobId || value.imageSha256 !== digest) {
      throw new Error('复核结果与当前画面不匹配。');
    }
    if (value.status === 'completed') return value;
    if (value.status !== 'running') throw new Error('复核状态无效。');
    const elapsed = performance.now() - started;
    pollDelay = elapsed < 300 ? 24 : elapsed < 1000 ? 70 : 200;
  }
}

async function recognize(image, controller) {
  const signal = AbortSignal.any([controller, AbortSignal.timeout(18000)]);
  const response = await fetch('/api/vision/tank-screening', {
    method: 'POST', body: image.bytes, headers: { 'Content-Type': image.blob.type }, signal,
  });
  const value = await response.json();
  if (!response.ok) {
    const failure = new Error(value.error || '本机识别服务暂不可用。');
    failure.status = response.status;
    throw failure;
  }
  if (value.status !== 'completed' || value.mode !== YOLO || value.imageSha256 !== image.digest ||
    !Array.isArray(value.detections) || !Number.isFinite(value.latencyMs) ||
    !Number.isInteger(value.width) || value.width < 1 || !Number.isInteger(value.height) || value.height < 1 ||
    value.detections.some(candidate => !Array.isArray(candidate.box) || candidate.box.length !== 4 ||
      candidate.box.some(coordinate => !Number.isFinite(coordinate) || coordinate < 0 || coordinate > 1))) {
    throw new Error('识别结果与当前画面不匹配。');
  }
  return value;
}

function sampleFrame(canvas) {
  const scale = Math.min(1, 128 / Math.max(captureCanvas.width, captureCanvas.height));
  const width = Math.max(1, Math.round(captureCanvas.width * scale));
  const height = Math.max(1, Math.round(captureCanvas.height * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(captureCanvas, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

function resetOverlay(canvas) {
  canvas.hidden = true;
  delete canvas.dataset.sequence;
  delete canvas.dataset.sampleSequence;
  delete canvas.dataset.source;
  delete canvas.dataset.reviewSource;
  delete canvas.dataset.reviewed;
  delete canvas.dataset.reviewLatency;
  delete canvas.dataset.reviewSequence;
  delete canvas.dataset.reviewReadyAt;
}

function drawReviewedBoxes(boxes, frame) {
  const canvas = mirrorOverlay;
  if (!boxes.length) {
    if (!canvas.hidden) resetOverlay(canvas);
    return;
  }
  if (canvas.width !== frame.width || canvas.height !== frame.height) {
    canvas.width = frame.width;
    canvas.height = frame.height;
  } else {
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  }
  paintBoxes(canvas, boxes);
  canvas.dataset.sequence = String(frame.sequence);
  canvas.dataset.sampleSequence = String(frame.sequence);
  canvas.dataset.source = 'YOLO';
  canvas.dataset.reviewSource = QWEN_LIVE;
  canvas.hidden = false;
}

function reviewForFrame(track, frame, before = Infinity) {
  return track.subject.reviews.findLast(review => review.at <= frame.at && frame.at < review.expiresAt &&
    review.readyAt <= before && reviewIsCurrent(review, track, frame.pixels, frame.scene));
}

function completedCandidates(frame, now) {
  const candidates = [];
  for (const track of frame.tracks) {
    const review = reviewForFrame(track, frame, now);
    if (!review && (!reviewClasses.size || reviewClasses.has(track.detection.class))) return null;
    candidates.push({ track, review });
  }
  return candidates;
}

function renderDelayedOverlay(frame, candidates) {
  const reviewed = candidates.filter(item => item.review);
  const supported = reviewed.filter(({ review }) => review.review === 'match');
  const boxes = supported.map(({ track: { detection } }) => ({
    ...detection, annotation: REVIEW_MATCH_LABEL,
  }));
  drawReviewedBoxes(boxes, frame);

  const latest = supported.reduce((last, { review }) => !last || last.readyAt < review.readyAt ? review : last, null);
  if (latest) {
    mirrorOverlay.dataset.reviewed = String(supported.length);
    mirrorOverlay.dataset.reviewLatency = String(latest.latencyMs);
    mirrorOverlay.dataset.reviewSequence = String(latest.sequence);
    mirrorOverlay.dataset.reviewReadyAt = String(latest.readyAt);
  }

  const classes = [...new Set(candidates.map(({ track }) => names[track.detection.class] || track.detection.class))];
  const coarse = 'YOLO 初筛 · 第 ' + frame.sequence + ' 帧 · ' +
    (classes.length ? candidates.length + ' 个候选（' + classes.join('、') + '）' : '未检出候选');
  if (yoloStatus.textContent !== coarse) yoloStatus.textContent = coarse;

  const detail = [];
  if (!candidates.length) detail.push('没有待细筛目标');
  else {
    const labels = [...new Set(boxes.map(box => names[box.class] || box.class))];
    detail.push(boxes.length ? '已标注 ' + boxes.length + ' 处' + labels.join('、') + '，待人工核实' : '本帧暂无通过细筛的目标');
    const rejected = reviewed.filter(({ review }) => review.review === 'no_match').length;
    const uncertain = reviewed.length - supported.length - rejected;
    const coarseOnly = candidates.length - reviewed.length;
    if (rejected) detail.push('未支持 ' + rejected);
    if (uncertain) detail.push('无法判断 ' + uncertain);
    if (coarseOnly) detail.push('仅初筛 ' + coarseOnly);
  }
  const text = QWEN + ' 细筛 · ' + detail.join(' · ');
  if (liveReviewStatus.textContent !== text) liveReviewStatus.textContent = text;
}

function prepareReviewWorker(session = singleFrameWarmup) {
  const now = performance.now();
  if (!canWarmLiveReview || document.hidden || now < session.nextWarmup) return;
  if (session !== singleFrameWarmup && (job || replayStage.dataset.view !== 'live')) return;
  session.nextWarmup = now + 45000;
  void fetch(QWEN_API + '/live/prepare', {
    method: 'POST', cache: 'no-store', signal: session.controller?.signal,
  }).then(response => {
    if (!response.ok) session.nextWarmup = performance.now() + 5000;
  }).catch(() => { session.nextWarmup = performance.now() + 5000; });
}

function canStartReview(source, now) {
  return now - source.at <= MAX_REVIEW_DELAY_MS - MIN_REVIEW_TIME_MS;
}

function queueReviews(session, source) {
  if (!canWarmLiveReview || job || document.hidden || replayStage.dataset.view !== 'live') return;
  const now = performance.now();
  for (const [subject, task] of session.reviewQueue) {
    if (!canStartReview(task.source, now)) session.reviewQueue.delete(subject);
  }
  if (!canStartReview(source, now)) return;
  for (const track of source.tracks) {
    if (session.reviewQueue.size >= MAX_QUEUED_REVIEWS) break;
    const { subject } = track;
    const active = session.activeReview;
    if (!reviewClasses.has(track.detection.class) || reviewForFrame(track, source) ||
        session.reviewQueue.has(subject) ||
        active?.track.subject === subject) continue;
    session.reviewQueue.set(subject, { source, track });
  }
  runQueuedReview(session);
}

function runQueuedReview(session) {
  const now = performance.now();
  if (camera !== session || session.liveReview || !canLiveReview || job || document.hidden ||
      replayStage.dataset.view !== 'live' || now < session.nextReview) return;
  for (const [subject, task] of session.reviewQueue) {
    session.reviewQueue.delete(subject);
    if (!reviewClasses.has(task.track.detection.class) || !canStartReview(task.source, now) ||
        reviewForFrame(task.track, task.source)) continue;
    startLiveReview(session, task);
    break;
  }
}

async function cropReviewFrame(image, region) {
  const bitmap = await createImageBitmap(image.blob);
  try {
    const [x, y, width, height] = region;
    const cropWidth = width * bitmap.width;
    const cropHeight = height * bitmap.height;
    if (Math.min(cropWidth, cropHeight) < 4) return null;
    const scale = Math.min(1, REVIEW_MAX_SIDE / Math.max(cropWidth, cropHeight));
    const crop = document.createElement('canvas');
    crop.width = Math.max(1, Math.round(cropWidth * scale));
    crop.height = Math.max(1, Math.round(cropHeight * scale));
    crop.getContext('2d', { alpha: false }).drawImage(bitmap, x * bitmap.width, y * bitmap.height,
      cropWidth, cropHeight, 0, 0, crop.width, crop.height);
    return crop;
  } finally {
    bitmap.close();
  }
}

async function reviewCandidate(image, candidate, signal, source) {
  const reviewClass = candidate.class;
  const manual = !source;
  const region = reviewRegion(candidate.box, reviewClass === 'CRACK' ? 0.4 : undefined);
  const crop = await cropReviewFrame(image, region);
  if (!crop) return null;
  const local = await reviewCrop(crop, reviewClass, manual, signal);
  // A close-up of a small brown edge can lose all evidence of the surrounding equipment.
  const needsContext = reviewClass === 'CORROSION' && region[2] < 0.5 && region[3] < 0.5;
  if (local.review !== 'match' || !needsContext) return local;
  signal.throwIfAborted();
  // Small corrosion candidates in this image use the same full-frame crop and prompt.
  let contextMs = 0;
  if (image.corrosionOverview === undefined) {
    const overview = await cropReviewFrame(image, [0, 0, 1, 1]);
    if (!overview) return null;
    const context = await reviewCrop(overview, reviewClass, manual, signal);
    image.corrosionOverview = context.review;
    contextMs = context.latencyMs;
  }
  return {
    review: image.corrosionOverview === 'match' ? 'match' : 'uncertain',
    latencyMs: local.latencyMs + contextMs,
  };
}

function startLiveReview(session, task) {
  const { source, track } = task;
  // The model may finish after this picture expires. Newer frames can use the verdict
  // only if YOLO and the appearance checks still identify the same tracked candidate.
  const signal = AbortSignal.any([session.controller.signal, AbortSignal.timeout(LIVE_REVIEW_TIMEOUT_MS)]);
  session.activeReview = task;
  session.liveReview = reviewCandidate(source.image, track.detection, signal, source).then(value => {
    const readyAt = performance.now();
    if (!value || camera !== session) return;
    const { subject, region, appearance, scene } = track;
    const cutoff = session.currentFrame.at - MAX_REVIEW_DELAY_MS;
    subject.reviews = subject.reviews.filter(review => review.expiresAt > cutoff);
    subject.reviews.push({ region, appearance, scene, at: source.at, sequence: source.sequence,
      review: value.review, latencyMs: value.latencyMs, readyAt, expiresAt: source.at + REVIEW_CACHE_MS });
  }).catch(error => {
    if (camera !== session) return;
    const now = performance.now();
    const timedOut = error.name === 'TimeoutError';
    if (mirror.hidden && replayStage.dataset.view === 'live') {
      liveReviewStatus.textContent = QWEN + (error.busy ? ' 复核繁忙，等待下一帧'
        : timedOut ? ' 本次复核超时，等待下一帧' : ' 局部复核暂不可用');
    }
    session.nextReview = now + (error.busy || timedOut ? 200 : 1000);
    if (error.busy && canStartReview(source, session.nextReview) &&
        !session.reviewQueue.has(track.subject) && session.reviewQueue.size < MAX_QUEUED_REVIEWS)
      session.reviewQueue.set(track.subject, task);
  }).finally(() => {
    session.activeReview = null;
    session.liveReview = null;
    if (camera === session) {
      runQueuedReview(session);
      renderDelayedView(session);
    }
  });
}

async function reviewCrop(crop, reviewClass, manual, signal) {
  let blob = await jpeg(crop);
  if (blob.size > REVIEW_MAX_BYTES) blob = await jpeg(crop, 0.75);
  const image = await makeImage(blob);
  const headers = { 'Content-Type': image.blob.type, 'X-Review-Class': reviewClass };
  if (manual) headers['X-Review-Mode'] = 'manual';
  let response;
  for (;;) {
    signal.throwIfAborted();
    response = await fetch(QWEN_API + '/live', { method: 'POST', body: image.bytes, signal, headers });
    if (!manual || response.status !== 429) break;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  if (response.status !== 202) {
    const error = new Error((await response.json().catch(() => ({}))).error || '局部复核任务未开始。');
    error.busy = response.status === 429;
    throw error;
  }
  const value = await waitForReview(await response.json(), image.digest, signal);
  if (value.mode !== (manual ? QWEN_MANUAL : QWEN_LIVE) || value.class !== reviewClass ||
      value.width !== crop.width || value.height !== crop.height || !REVIEW_VERDICTS.has(value.review) ||
      !Number.isFinite(value.latencyMs) || value.latencyMs < 0) {
    throw new Error('局部复核结果与候选区域不匹配。');
  }
  return value;
}

async function detectLive(session, source) {
  const { at, width, height } = source;
  const timeline = session.timeline;
  try {
    const pixels = sampleFrame(session.sampleCanvas);
    const scene = signature(pixels);
    const screenBlob = capture(captureCanvas, width, height);
    const fullBlob = source.jpeg || (Math.max(width, height) <= 1024 ? screenBlob : jpeg(captureCanvas));
    const [image, displayJpeg] = await Promise.all([screenBlob.then(makeImage), fullBlob]);
    image.coarse = await recognize(image, session.controller.signal);
    if (camera !== session || session.timeline !== timeline || performance.now() - at >= MAX_REVIEW_DELAY_MS) return;
    yoloStatus.dataset.samples = String(++session.samples);
    const tracks = updateTracks(session.tracks, image.coarse.detections, pixels, scene, at);
    session.tracks = tracks;
    const frame = { ...source, pixels, scene, tracks, jpeg: displayJpeg, image };
    timeline.add(frame);
    queueReviews(session, frame);
    renderDelayedView(session);
  } catch (error) {
    if (camera !== session || session.timeline !== timeline) return;
    if (error.status === 429) session.nextSample = performance.now() + SAMPLE_MS;
    else session.tracks = [];
    if (mirror.hidden && replayStage.dataset.view === 'live') {
      yoloStatus.textContent = error.status === 429 ? 'YOLO 初筛繁忙，等待下一帧' : 'YOLO 初筛暂不可用';
    }
  }
}

async function renderSnapshot(image, detections, mode) {
  const bitmap = await createImageBitmap(image.blob);
  try {
    if (bitmap.width !== image.coarse.width || bitmap.height !== image.coarse.height) {
      throw new Error('识别结果尺寸与抓拍不一致。');
    }
    result.width = bitmap.width;
    result.height = bitmap.height;
    result.getContext('2d').drawImage(bitmap, 0, 0);
    showCandidates(paintBoxes(result, detections));
    result.dataset.digest = image.digest;
    result.dataset.model = mode;
    showReviewView('snapshot');
  } finally {
    bitmap.close();
  }
}

async function reviewSnapshot(image, controller) {
  const candidates = image.coarse.detections;
  const supportsReview = reviewClasses;
  const signal = AbortSignal.any([controller, AbortSignal.timeout(MANUAL_REVIEW_TIMEOUT_MS)]);
  const supported = [];
  let rejected = 0;
  let uncertain = 0;
  let coarseOnly = 0;
  let failed = 0;
  let failure;
  for (const candidate of candidates) {
    if (!supportsReview.has(candidate.class)) {
      coarseOnly++;
      continue;
    }
    try {
      signal.throwIfAborted();
      const value = await reviewCandidate(image, candidate, signal);
      if (value?.review === 'match') supported.push({ ...candidate, annotation: REVIEW_MATCH_LABEL });
      else if (value?.review === 'no_match') rejected++;
      else uncertain++;
    } catch (error) {
      controller.throwIfAborted();
      failed++;
      failure = error;
    }
  }
  await renderSnapshot(image, supported, QWEN_MANUAL);
  const detail = [image.label];
  if (candidates.length) {
    detail.push('通过细筛 ' + supported.length + ' 处' + (supported.length ? '，待人工核实' : ''));
    if (rejected) detail.push('未支持 ' + rejected + ' 处');
    if (uncertain) detail.push('无法判断 ' + uncertain + ' 处');
    if (coarseOnly) detail.push('仅初筛 ' + coarseOnly + ' 处');
    if (failed) detail.push('未完成 ' + failed + ' 处',
      failure.name === 'TimeoutError' ? '复核超时' : failure.message);
  } else detail.push('本帧 YOLO 未检出候选');
  const completed = failed === 0;
  const label = completed ? '单帧复核完成' : failed === candidates.length ? '单帧复核失败' : '单帧复核部分完成';
  reviewState(completed ? 'live' : 'error', label, QWEN + ' · ' + detail.join(' · '));
}

async function inference(review) {
  const shown = camera?.presented;
  if (job || liveRecording || (review ? !snapshot?.coarse || !canReview : !(shown || photo))) return;
  const modelName = review ? QWEN : 'YOLO11s';
  const operation = { kind: review ? 'still-review' : 'still-yolo', controller: new AbortController() };
  job = operation;
  updateButtons();
  try {
    if (review) {
      const current = snapshot;
      reviewState('starting', '单帧复核中', modelName + ' 正在细筛' + current.label + '的 YOLO 候选…');
      await camera?.liveReview;
      await reviewSnapshot(current, operation.controller.signal);
    } else {
      prepareReviewWorker();
      snapshot = null;
      const label = shown ? '第 ' + shown.sequence + ' 帧' : photo.name;
      reviewState('starting', '单帧识别中', modelName + ' 正在分析' + label + '…');
      const image = { label, ...(shown ? shown.image : await makeImage(photo.blob)) };
      if (!image.coarse) image.coarse = await recognize(image, operation.controller.signal);
      await renderSnapshot(image, image.coarse.detections, YOLO);
      snapshot = image;
      reviewState('live', '单帧初筛完成',
        modelName + ' · ' + label + ' · ' + candidateText(image.coarse) + ' · ' +
        (image.coarse.latencyMs / 1000).toFixed(2) + ' 秒');
    }
  } catch (error) {
    reviewState('error', review ? '单帧复核失败' : '单帧识别失败',
      error.name === 'TimeoutError' ? '识别已超时。' : error.message);
  } finally {
    job = null;
    updateButtons();
  }
}

async function loadPhoto() {
  const file = $('file').files[0];
  photo = null;
  snapshot = null;
  $('file-name').textContent = '';
  $('file-name').hidden = true;
  updateButtons();
  if (!file) return;
  try {
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      throw new Error('请选择 2 MiB 以内的 JPG 或 PNG 样图。');
    }
    prepareReviewWorker();
    const bitmap = await createImageBitmap(file);
    try {
      const blob = await capture(bitmap, bitmap.width, bitmap.height);
      if ($('file').files[0] !== file || camera) return;
      photo = { name: file.name, blob };
    } finally {
      bitmap.close();
    }
    $('file-name').textContent = photo.name;
    $('file-name').hidden = false;
    cameraError('');
  } catch (error) {
    cameraError(error.message);
  }
  updateButtons();
}
async function refreshAvailability() {
  const previouslyReady = canLiveReview;
  try {
    const response = await fetch(QWEN_API + '/status', { cache: 'no-store' });
    if (!response.ok) throw new Error('模型状态暂不可用。');
    const availability = await response.json();
    reviewClasses = new Set(Array.isArray(availability.classes)
      ? availability.classes.filter(name => Object.hasOwn(names, name)) : []);
    canReview = availability.qwen === true && reviewClasses.size > 0;
    canWarmLiveReview = canReview && availability.live === true;
    canLiveReview = canWarmLiveReview && availability.ready === true;
    if (!canReview) reviewAvailability = '运行环境尚未就绪';
    else if (!canWarmLiveReview) reviewAvailability = '当前环境支持单帧复核';
    else if (canLiveReview) reviewAvailability = '已就绪';
    else reviewAvailability = availability.preparing === true ? '正在加载模型' : '等待加载模型';
  } catch {
    reviewClasses = new Set();
    canReview = false;
    canWarmLiveReview = false;
    canLiveReview = false;
    reviewAvailability = '模型状态暂不可用';
  }
  $('qwen-status').textContent = QWEN + ' · ' + reviewAvailability;
  if (camera) {
    if (previouslyReady && !canLiveReview) camera.nextWarmup = 0;
    prepareReviewWorker(camera);
    if (!previouslyReady && canLiveReview) runQueuedReview(camera);
  }
  if (!camera) prepareReviewWorker();
  if (camera?.sequence && mirror.hidden && replayStage.dataset.view === 'live' && !canLiveReview) {
    liveReviewStatus.textContent = QWEN + ' · ' + reviewAvailability;
  }
  updateLiveReviewBadge();
  updateButtons();
}

try { input.value = localStorage.getItem('tankcam.station.host') || input.defaultValue; } catch {}
function connectSelectedCamera() {
  switch (sourceSelect.value) {
    case 'xiao-wifi': return connectNetworkCamera(false, 'wifi');
    case 'ov3660-usb': return connectNetworkCamera(true);
    case 'network': return connectNetworkCamera();
    case 'computer': return connectUsbCamera();
    case 'hotspot': return connectNetworkCamera(false, 'hotspot');
  }
}
sourceSelect.addEventListener('change', updateButtons);
$('connect').addEventListener('click', connectSelectedCamera);
$('stop').addEventListener('click', () => stopCamera());
$('start-recording').addEventListener('click', beginRecording);
$('finish-recording').addEventListener('click', finishRecording);
$('sync').addEventListener('click', () => {
  if (!camera) snapshot = null;
  showReviewView('live');
  updateButtons();
  ($('snapshot').disabled ? $('connect') : $('snapshot')).focus();
});
$('snapshot').addEventListener('click', () => inference(false));
$('review').addEventListener('click', () => inference(true));
singleFramePanel.addEventListener('toggle', () => { if (singleFramePanel.open) prepareReviewWorker(); });
$('file').addEventListener('change', loadPhoto);
window.addEventListener('pagehide', () => {
  stopCamera();
  job?.controller.abort();
});
stopCamera();
void lastTankRecording().then(saved => {
  if (saved && $('recording-status').dataset.state === 'idle') showSavedRecording(saved);
}).catch(() => {});
async function pollAvailability() {
  if (checkingAvailability) return;
  checkingAvailability = true;
  clearTimeout(availabilityTimer);
  await refreshAvailability();
  checkingAvailability = false;
  const warming = canWarmLiveReview && !canLiveReview && !document.hidden &&
    (camera || singleFramePanel.open || performance.now() < singleFrameWarmup.nextWarmup);
  availabilityTimer = setTimeout(pollAvailability, warming ? 350 : 5000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (camera) renderDelayedView(camera);
    void pollAvailability();
  }
});
void pollAvailability();
const initialCamera = new URLSearchParams(location.search).get('camera');
if (['ov3660-usb', 'xiao-wifi'].includes(initialCamera)) {
  sourceSelect.value = initialCamera;
  void connectSelectedCamera();
}

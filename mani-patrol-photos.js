const serviceHost = (typeof location !== 'undefined' && location.hostname) ? (location.hostname.includes(':') ? `[${location.hostname}]` : location.hostname) : '127.0.0.1';
export const trackingOrigin = `http://${serviceHost}:18746`;
const clock = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'});

export function captureTime(value) {
  const time = new Date(value);
  return value && Number.isFinite(time.getTime()) ? clock.format(time) : '—';
}

export function measurements(row) {
  if (!row) return ['—', '—', '—'];
  const wall = row.rangeMethod === 'wall' && Number.isFinite(row.bodyClearanceM);
  const axes = row.measuredAxes;
  const synced = Array.isArray(axes) && axes.length === 2 && axes.every(Number.isFinite)
    && Number.isFinite(row.axesDeltaMs) && Math.abs(row.axesDeltaMs) <= 150;
  let distance = wall ? row.bodyClearanceM.toFixed(3) + ' m' : '待核实';
  if (!wall && Number.isFinite(row.clearanceMinM) && Number.isFinite(row.clearanceMaxM))
    distance = row.clearanceMinM.toFixed(2) + '–' + row.clearanceMaxM.toFixed(2) + ' m（估）';
  return [distance, wall ? '罐壁已确认' : '待核实', synced ? axes.join(' / ') : '缺同帧实读'];
}

export function setReadings(find, row) {
  const values = measurements(row);
  ['clearance','wall','axes'].forEach((name, i) => {find(name).textContent = values[i];});
}

export function photoView(host) {
  host.append(document.getElementById('console-photo-template').content.cloneNode(true));
  const img = host.querySelector('img'), box = host.querySelector('.photo-box');
  const error = host.querySelector('.photo-alert');
  let validBox = false, showBox = true, expected = '';
  img.crossOrigin = 'anonymous';
  const drawBox = () => {box.hidden = !showBox || !validBox || img.hidden;};
  img.onload = () => {
    if (img.currentSrc !== expected) return;
    img.hidden = false; error.hidden = true; drawBox();
  };
  img.onerror = () => {
    if (img.currentSrc !== expected) return;
    img.hidden = true; error.hidden = false; box.hidden = true;
  };
  function show(row, url) {
    const rect = row.box;
    validBox = Array.isArray(rect) && rect.length === 4 && rect.every(Number.isFinite)
      && rect[2] > 0 && rect[3] > 0;
    if (validBox) {
      ['left','top','width','height'].forEach((key, i) => {box.style[key] = 100 * rect[i] + '%';});
    }
    if (img.getAttribute('src') !== url) {
      expected = new URL(url, document.baseURI).href;
      img.hidden = true; box.hidden = true;
      error.hidden = true;
      img.alt = '车载相机抓拍原图，帧 ' + row.seq;
      img.src = url;
    }
    drawBox();
    host.querySelector('[data-photo-time]').textContent = captureTime(row.captured) + ' 抓拍';
    host.querySelector('[data-photo-frame]').textContent = '帧 ' + row.seq;
  }
  return {show, boxes(enabled) {showBox = enabled; drawBox();}};
}

export function thumbnail(row, url, label, handler, selected = false) {
  const button = document.createElement('button'), image = new Image();
  button.type = 'button';
  button.className = 'photo-thumb';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(selected));
  button.title = label;
  image.alt = '';
  image.crossOrigin = 'anonymous';
  image.src = url;
  button.append(image);
  button.onclick = handler;
  return button;
}


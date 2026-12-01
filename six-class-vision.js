const surface = document.getElementById('nav-camera-dock')?.shadowRoot || document;
const find = id => surface.getElementById(id);
const dialog = document.createElement('dialog');
dialog.id = 'six-class-dialog';
dialog.className = 'lp-panel';
dialog.setAttribute('aria-labelledby', 'six-class-title');
dialog.innerHTML = `<div class="lp-panel-head">
    <h2 id="six-class-title">YOLO 六类图像识别</h2>
    <button id="six-class-close" type="button" class="lp-button">关闭</button>
  </div>
  <p class="lp-help">鼓包、裂纹、结霜、指示灯、锈蚀、液体泄漏。图片在本机处理。</p>
  <form id="six-class-form">
    <label for="six-class-file">巡检图片</label>
    <input id="six-class-file" type="file" accept="image/jpeg,image/png" required>
    <button id="six-class-run" type="submit" class="lp-button lp-primary" disabled>开始识别</button>
  </form>
  <p id="six-class-status" class="lp-help" role="status">请选择 JPG 或 PNG 图片。</p>
  <figure id="six-class-preview" hidden>
    <div class="six-class-picture">
      <img id="six-class-image" alt="本次检测的巡检图片">
      <svg id="six-class-overlay" aria-hidden="true"></svg>
    </div>
    <ul id="six-class-results" aria-label="本次检测候选"></ul>
  </figure>`;
(surface===document?document.body:surface).append(dialog);
const form = find('six-class-form');
const input = find('six-class-file');
const run = find('six-class-run');
const status = find('six-class-status');
const preview = find('six-class-preview');
const image = find('six-class-image');
const overlay = find('six-class-overlay');
const results = find('six-class-results');
const classes = {
  BULGE: '鼓包', CRACK: '裂纹', FROST: '结霜', INDICATOR: '指示灯',
  CORROSION: '锈蚀', LIQUID_LEAK: '液体泄漏',
};
const colors = ['#fbbf24', '#ff7f96', '#67e8f9', '#86efac', '#fb923c', '#c4b5fd'];
let active = null;
let previewUrl = '';

function resetPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  preview.hidden = true;
  image.removeAttribute('src');
  overlay.replaceChildren();
  results.replaceChildren();
}

function draw(detections, width, height) {
  overlay.setAttribute('viewBox', [0, 0, width, height].join(' '));
  const ns = 'http://www.w3.org/2000/svg';
  for (const [index, item] of detections.entries()) {
    const name = classes[item.class];
    if (!name || item.box.length !== 4) throw Error('识别结果格式无效。');
    const [x, y, w, h] = item.box.map((value, i) => value * (i % 2 ? height : width));
    const color = colors[Object.keys(classes).indexOf(item.class)];
    const rect = document.createElementNS(ns, 'rect');
    for (const [key, value] of Object.entries({
      x, y, width: w, height: h, fill: 'none', stroke: color, 'stroke-width': 2,
      'vector-effect': 'non-scaling-stroke',
    })) rect.setAttribute(key, value);
    overlay.append(rect);
    const row = document.createElement('li');
    row.style.setProperty('--class-color', color);
    row.textContent = name + ' · ' + (item.confidence * 100).toFixed(1) + '%';
    results.append(row);
  }
}

find('six-class-open').addEventListener('click', () => dialog.showModal());
find('six-class-close').addEventListener('click', () => dialog.close());
input.addEventListener('change', () => {
  resetPreview();
  run.disabled = !input.files.length;
  status.textContent = input.files.length ? '已选择 ' + input.files[0].name : '请选择 JPG 或 PNG 图片。';
});
dialog.addEventListener('close', () => {
  active?.abort();
  active = null;
  input.disabled = false;
  form.reset();
  run.disabled = true;
  resetPreview();
  status.textContent = '请选择 JPG 或 PNG 图片。';
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (active || !input.files.length) return;
  const picture = input.files[0];
  if (!['image/jpeg', 'image/png'].includes(picture.type) || picture.size < 4 || picture.size > 2 * 1024 * 1024) {
    status.textContent = '请选择不超过 2 MiB 的 JPG 或 PNG 图片。';
    return;
  }
  const request = new AbortController();
  active = request;
  resetPreview();
  input.disabled = run.disabled = true;
  status.textContent = '正在本机识别…';
  try {
    const response = await fetch('/api/vision/six-class', {
      method: 'POST', body: picture, headers: {'Content-Type': picture.type},
      cache: 'no-store', signal: request.signal,
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '识别失败，请重试。');
    if (active !== request) return;
    previewUrl = URL.createObjectURL(picture);
    image.src = previewUrl;
    await image.decode();
    if (active !== request) return;
    if (result.width !== image.naturalWidth || result.height !== image.naturalHeight)
      throw Error('识别结果与图片尺寸不一致。');
    draw(result.detections, result.width, result.height);
    preview.hidden = false;
    status.textContent = (result.detections.length
      ? '发现 ' + result.detections.length + ' 个候选，需人工复核。'
      : '未发现候选。') + ' 本机推理 ' + Math.round(result.latencyMs) + ' 毫秒。';
  } catch (error) {
    if (active === request) {
      resetPreview();
      status.textContent = error.message || '识别失败，请重试。';
    }
  } finally {
    if (active === request) {
      active = null;
      input.disabled = run.disabled = false;
    }
  }
});

function openFromLink(){if(location.hash==='#six-class'&&!dialog.open)dialog.showModal();}
window.addEventListener('hashchange',openFromLink);
dialog.addEventListener('close',()=>{if(location.hash==='#six-class')history.replaceState(null,'',location.pathname+location.search);});
openFromLink();

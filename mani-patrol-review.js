import {captureTime, photoView, setReadings, thumbnail} from './mani-patrol-photos.js';

const panel = document.getElementById('view-replay');
const find = key => panel.querySelector('[data-review="' + key + '"]');
const folder = './assets/mani-six-r22/';
const viewer = photoView(find('photo'));
let archive, loading = false, index = 0, timer = 0;
const date = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'});

function metric(host, number, unit) {
  const small = document.createElement('small');
  small.textContent = unit;
  host.replaceChildren(document.createTextNode(number), small);
}
function pause() {
  clearInterval(timer); timer = 0;
  find('play').textContent = '播放抓拍';
  find('play').setAttribute('aria-pressed','false');
}
function select(position, automatic = false) {
  if (!archive) return;
  const {photos} = archive;
  index = Math.max(0, Math.min(photos.length - 1, position));
  if (!automatic || index === photos.length - 1) pause();
  const row = photos[index];
  viewer.show(row, folder + row.file);
  viewer.boxes(find('boxes').checked);
  setReadings(find, row);
  find('measurement-frame').textContent = '帧 ' + row.seq;
  find('index').textContent = (index + 1) + ' / ' + photos.length;
  find('seek').value = String(index + 1);
  find('prev').disabled = index === 0;
  find('next').disabled = index === photos.length - 1;
  const start = Math.max(0, Math.min(photos.length - 5, index - 2));
  const strip = find('strip');
  const focused = strip.contains(document.activeElement);
  strip.replaceChildren(...photos.slice(start,start + 5).map((photo, i) => {
    const at = start + i;
    return thumbnail(photo, folder + photo.file, '第 ' + (at + 1) + ' 张抓拍，' + captureTime(photo.captured), () => select(at), at === index);
  }));
  if (focused) strip.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
  const station = row.stationReached?.at(-1);
  find('visits').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.id === station)));
}
function render(record) {
  const {receipt, photos, comparison} = record;
  const metrics = comparison.find(row => row.round === record.round);
  find('date').textContent = date.format(new Date(photos[0].captured)) + '　·　MANI-01 实车记录';
  metric(find('coverage'), (100 * metrics.complete / metrics.moving).toFixed(2), '%');
  metric(find('accuracy'), String(Number((100 * metrics.matchedClosest / metrics.comparable).toFixed(2))), '%');
  find('coverage-detail').textContent = metrics.complete + ' / ' + metrics.moving + ' 个行进样本';
  find('accuracy-detail').textContent = metrics.matchedClosest + ' / ' + metrics.comparable + ' 个同屏可比样本';
  metric(find('visual-gap'),metrics.longestNoVisualMovingS.toFixed(2),'s');
  metric(find('evidence-gap'),metrics.longestNoCompleteMovingS.toFixed(2),'s');
  find('park').textContent = receipt.stopConfirmed ? '已确认停稳' : '停车待确认';
  metric(find('distance'),receipt.odometryM.toFixed(3),'m');
  metric(find('error'),(100 * receipt.finishErrorM).toFixed(2),'cm');
  find('finish').textContent = receipt.stationPassages.length + ' / 6 点已到达　·　' +
    (receipt.finishMode === 'return' && receipt.phase === 'completed' ? '已回到出发位置' : '末点停车');
  find('visits').replaceChildren(...receipt.stationPassages.map(visit => {
    const li = document.createElement('li'), button = document.createElement('button');
    const id = document.createElement('b'), time = document.createElement('time'), distance = document.createElement('span');
    id.textContent = visit.id;
    time.textContent = captureTime(visit.stamp * 1000);
    distance.textContent = visit.wheelM.toFixed(3) + ' m';
    const first = photos.findIndex(row => row.stationReached?.at(-1) === visit.id);
    button.type = 'button'; button.disabled = first < 0; button.dataset.id = visit.id;
    button.setAttribute('aria-label',visit.id + ' 已到达，查看该路段抓拍');
    button.title = '查看经过 ' + visit.id + ' 后的第一张抓拍';
    button.onclick = () => select(first);
    button.append(id,time,distance);li.append(button);
    return li;
  }));
  find('comparison').replaceChildren(...comparison.map(row => {
    const tr = document.createElement('tr');
    const values = ['第 ' + row.round + ' 轮',row.complete + ' / ' + row.moving,row.matchedClosest + ' / ' + row.comparable,
      row.longestNoVisualMovingS.toFixed(2) + ' s',row.longestNoCompleteMovingS.toFixed(2) + ' s',
      row.phase === 'completed' ? '闭环 · ' + (row.stopped ? '已停稳' : '停车待确认') : (row.stopped ? '中途停稳' : '已中断')];
    values.forEach(value => {const cell = document.createElement('td');cell.textContent = value;tr.append(cell);});
    return tr;
  }));
  find('seek').max = String(photos.length);
  find('load').hidden = true;
  find('content').hidden = false;
  select(0);
}
async function route() {
  if (location.hash.split('?')[0] !== '#/replay' || document.hidden) {pause(); return;}
  if (archive || loading) return;
  loading = true;
  try {
    const response = await fetch(folder + 'run.json');
    if (!response.ok) throw Error('archive');
    const data = await response.json();
    if (!data.photos?.length || data.runId !== data.receipt?.runId) throw Error('receipt');
    archive = data;
    render(data);
  } catch {
    archive = undefined;
    find('load').hidden = false; find('content').hidden = true;
    find('load').textContent = '实测档案读取失败。';
    const retry = document.createElement('button');retry.type = 'button';retry.textContent = '重新读取';retry.onclick = route;
    find('load').append(retry);
  } finally {loading = false;}
}
find('prev').onclick = () => select(index - 1);
find('next').onclick = () => select(index + 1);
find('seek').oninput = e => select(Number(e.target.value) - 1);
find('boxes').onchange = e => viewer.boxes(e.target.checked);
find('play').onclick = () => {
  if (timer) {pause();return;}
  if (index === archive.photos.length - 1) select(0);
  find('play').setAttribute('aria-pressed','true');find('play').textContent = '暂停播放';
  timer = setInterval(() => select(index + 1,true), 1500);
};
window.addEventListener('hashchange',route);
window.addEventListener('pagehide',pause);
document.addEventListener('visibilitychange',route);
void route();


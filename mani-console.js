import {captureTime, measurements, photoView, setReadings, thumbnail, trackingOrigin} from './mani-patrol-photos.js';

export function patrolConsole(view) {
  const find = key => view.querySelector('[data-console="' + key + '"]');
  const savedHost = find('last-photo'), saved = photoView(savedHost);
  const dialog = document.getElementById('patrol-photo-dialog');
  const enlarged = photoView(dialog.querySelector('[data-dialog-image]'));
  dialog.querySelector('[data-dialog-close]').onclick = () => dialog.close();

  let run = null, active = false, rows = null, lastFetch = 0, pending = null, signature = '';
  let lastFrame = null, failed = false, visibleLock = null;
  const url = row => trackingOrigin + '/patrol-photos/' + run + '/' + row.file;
  let photoIndex = 0;
  function dialogPhoto() {
    const row = rows?.[photoIndex];
    if (!row) return;
    enlarged.show(row, url(row));
    dialog.querySelector('[data-dialog-index]').textContent = (photoIndex + 1) + ' / ' + rows.length;
    dialog.querySelector('[data-dialog-prev]').disabled = photoIndex === 0;
    dialog.querySelector('[data-dialog-next]').disabled = photoIndex === rows.length - 1;
    const [distance, wall, axes] = measurements(row);
    dialog.querySelector('[data-dialog-detail]').textContent = '距车身外沿 ' + distance + '　·　' + wall + '　·　双轴 ' + axes;
  }
  function openPhoto(row) {
    photoIndex = rows.findIndex(item => item.file === row.file);
    if (photoIndex < 0) return;
    dialogPhoto();
    if (active) dialog.show(); else dialog.showModal();
  }
  dialog.querySelector('[data-dialog-prev]').onclick = () => {if (photoIndex > 0) {photoIndex--; dialogPhoto();}};
  dialog.querySelector('[data-dialog-next]').onclick = () => {if (photoIndex < rows.length - 1) {photoIndex++; dialogPhoto();}};
  document.addEventListener('keydown',event => {
    if (event.key !== 'Escape') return;
    if (dialog.open) {
      if (!dialog.matches(':modal')) dialog.close();
      return;
    }
    if (event.defaultPrevented || event.target.matches?.('select') || document.querySelector('dialog[open]')) return;
    const panel = event.target.closest?.('.tracking-details[open], [data-patrol-ref="station-editor"][open], .console-tools > details[open]');
    if (panel && view.contains(panel)) {
      panel.open = false;
      panel.querySelector('summary').focus({preventScroll:true});
    }
  });
  find('all-photos').onclick = () => {if (rows?.length) openPhoto(rows[0]);};
  function display() {
    const last = rows?.at(-1);
    const useSaved = !active && Boolean(last);
    find('camera-source').textContent = active ? (lastFrame ? '车载实时' : '等待新帧') : useSaved ? '上次任务抓拍' : '待机';
    find('camera-source').dataset.live = String(active && Boolean(lastFrame));
    savedHost.hidden = !useSaved;
    find('empty').hidden = useSaved || (active && Boolean(lastFrame));
    if (useSaved) saved.show(last, url(last));
    setReadings(find, active ? lastFrame : useSaved ? last : null);
    const target = active ? lastFrame : last;
    const targetState = lastFrame?.servo === 'offline' ? 'gimbal-offline' : lastFrame?.state;
    find('target').dataset.state = active ? (targetState || 'waiting') : 'idle';
    find('saved-target').textContent = active ? '' : useSaved
      ? (last.tankTarget != null ? '抓拍目标 #' + last.tankTarget : '已保存抓拍') : '等待巡检';
    find('frame-id').textContent = target?.seq ?? '—';
    const detail = [];
    if (active && visibleLock) detail.push('本页连续跟踪 ' + ((visibleLock.latest - visibleLock.start) / 1000).toFixed(1) + ' s');
    if (active && Array.isArray(lastFrame?.tankDetections)) {
      const measured = lastFrame.tankDetections.filter(hit => hit.rangeMethod === 'wall' && Number.isFinite(hit.bodyClearanceM));
      detail.push('同屏 ' + lastFrame.tankDetections.length + ' 个候选，' + measured.length + ' 个有罐壁测距');
    } else if (!active && Number.isFinite(last?.odometryM)) detail.push('抓拍里程 ' + last.odometryM.toFixed(3) + ' m');
    find('lock-detail').textContent = detail.join('　·　');
    find('all-photos').hidden = !rows?.length;
    const count = rows === null ? '—' : String(rows.length) + ' 张';
    find('photos').textContent = failed ? '—' : count;
    const note = find('photo-note');
    note.textContent = failed ? '抓拍目录暂不可读，正在重试。' : rows?.length ? '' : active ? '等候本轮首张抓拍' : '暂无本轮抓拍';
    note.hidden = !note.textContent;
  }
  function refreshStrip() {
    const photos = rows || [];
    const numbers = new Set(), latest = [];
    for (let i = photos.length - 1; i >= 0 && latest.length < 3; i--) {
      const row = photos[i];
      if (row.tankTarget == null || numbers.has(row.tankTarget)) continue;
      numbers.add(row.tankTarget);
      latest.push(row);
    }
    const grouped = latest.length > 0;
    const tail = grouped ? latest : photos.slice(-3).reverse();
    const kind = find('photo-kind');
    kind.hidden = !tail.length;
    kind.textContent = grouped ? '每个跟踪编号取最新一张' : '最近抓拍';
    const key = JSON.stringify([run, ...tail.map(row => [row.file, row.tankTarget, row.captured])]);
    if (signature === key) return;
    signature = key;
    const images = tail.map(row => {
      const time = captureTime(row.captured);
      const id = grouped ? '跟踪 #' + row.tankTarget : '抓拍';
      const button = thumbnail(row, url(row), '查看' + id + ' ' + time + ' 原图，帧 ' + row.seq, () => openPhoto(row));
      const caption = document.createElement('span');
      const label = document.createElement('strong');
      label.textContent = id;
      const stamp = document.createElement('time');
      stamp.textContent = time;
      caption.append(label, stamp);
      button.append(caption);
      return button;
    });
    find('recent').replaceChildren(...images);
  }
  function frame(row) {
    const stamp = Date.parse(row?.captured);
    if (row?.servo !== 'offline' && row?.state === 'tracking' && row.box && row.tankTarget != null && Number.isFinite(stamp)) {
      const target = row.source + '/' + row.tankTarget;
      if (!visibleLock || target !== visibleLock.target || stamp < visibleLock.latest || stamp - visibleLock.latest > 1050)
        visibleLock = {target, start:stamp, latest:stamp};
      else visibleLock.latest = stamp;
    } else visibleLock = null;
    lastFrame = row;
    display();
  }
  async function photos(id) {
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 2400);
    try {
      const response = await fetch(trackingOrigin + '/patrol-photos/' + id, {cache:'no-store', signal:controller.signal});
      if (!response.ok) throw Error('photo list');
      const result = await response.json();
      if (pending !== controller || run !== id) return;
      if (result.runId !== id || !Array.isArray(result.photos)) throw Error('photo run');
      rows = result.photos;
      failed = false;
      refreshStrip();
      if (dialog.open) dialogPhoto();
    } catch {
      if (pending === controller && run === id) failed = true;
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {pending = null; display();}
    }
  }
  const passageList = find('passages');
  let previousPassages = '';
  function showPassages(state) {
    const order = state?.stationOrder || [];
    const arrived = new Map((state?.stationPassages || []).map(visit => [visit.id, visit]));
    const next = state?.active ? order.find(id => !arrived.has(id)) : null;
    const key = JSON.stringify([order, [...arrived].map(([id, visit]) => [id, visit.stamp]), next]);
    if (previousPassages === key) return;
    previousPassages = key;
    passageList.hidden = !order.length;
    passageList.replaceChildren(...order.map(id => {
      const visit = arrived.get(id);
      const item = document.createElement('li');
      const label = document.createElement('strong');
      const detail = document.createElement('span');
      item.dataset.state = visit ? 'arrived' : id === next ? 'next' : 'waiting';
      label.textContent = id;
      detail.textContent = visit ? (Number.isFinite(visit.stamp) ? captureTime(visit.stamp * 1000) : '已到达')
        : id === next ? '下一点' : '待到达';
      item.title = id + (visit ? ' 已到达 ' : ' ') + detail.textContent;
      item.append(label, detail);
      return item;
    }));
  }
  function sync(state, online, visible) {
    const six = online && visible && state?.routeProfile === 'six-fixed-v1' ? state : null;
    const id = six?.runId || null;
    const running = Boolean(six?.active);
    if (id !== run) {
      pending?.abort();
      pending = null; run = id; rows = null; lastFetch = 0; failed = false; lastFrame = null; visibleLock = null;
      if (dialog.open) dialog.close();
      refreshStrip();
    }
    if (active !== running) {lastFetch = 0; lastFrame = null; visibleLock = null;}
    active = running;
    if (!visible) return;
    const stationTotal = six?.stationTotal ?? 6;
    find('count').textContent = Array.isArray(six?.stationPassages) ? six.stationPassages.length + ' / ' + stationTotal : '—';
    find('distance').textContent = Number.isFinite(six?.odometryM) ? six.odometryM.toFixed(3) + ' m' : '—';
    const hasFinish = six?.phase === 'completed' && six.stopConfirmed === true && Number.isFinite(six.finishErrorM);
    view.dataset.completed = String(Boolean(six?.phase === 'completed' && six.stationPassages?.length === stationTotal && six.stopConfirmed && !six.reason));
    find('finish-metric').hidden = !hasFinish;
    find('finish-error').textContent = hasFinish ? (six.finishErrorM * 100).toFixed(2) + ' cm' : '—';
    showPassages(six);
    const stop = find('stop');
    stop.textContent = !online ? '待连接' : !six ? '待执行' : active ? (six.stopRequested ? '正在停车' : '执行中')
      : six.stopConfirmed === true ? '已确认停稳' : '待确认';
    stop.dataset.confirmed = String(!active && six?.stopConfirmed === true);
    const now = Date.now();
    if (id && !pending && (!lastFetch || now - lastFetch >= (active || failed ? 2800 : 15000))) {
      lastFetch = now;
      void photos(id);
    }
    display();
  }
  return {sync, frame};
}


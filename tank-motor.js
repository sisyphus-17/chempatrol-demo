export function initTankMotor(bridge) {
  const group = document.getElementById('tank-motor');
  const test = document.getElementById('tank-motor-test');
  const pair = document.getElementById('tank-motor-pair');
  const status = document.getElementById('tank-motor-status');
  const receipt = document.getElementById('tank-motor-receipt');
  let target;
  let pending = false;
  let retryTimer;
  let checking;
  let needsIdlePins = false;

  function buttons() {
    test.disabled = pending || !target?.ready;
    pair.hidden = target?.channel !== 'wifi' || target.paired;
    pair.disabled = pending;
  }

  function report(text) {
    receipt.hidden = !text;
    receipt.textContent = text;
  }

  async function request(path, body) {
    const options = { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000) };
    if (body !== undefined) {
      options.method = 'POST';
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    const response = await fetch(bridge + path, options);
    if (response.status === 404 || response.status === 501) {
      throw new Error('本机桥接服务需要更新后才能控制转臂。');
    }
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || '转臂控制器暂不可用。');
      error.code = data.code;
      throw error;
    }
    return data;
  }

  async function check(device) {
    clearTimeout(retryTimer);
    if (device !== target || !device?.live) return;
    const checkId = Symbol();
    checking = checkId;
    try {
      const state = await request('/motor/status' + device.query);
      if (device !== target || checkId !== checking) return;
      const pins = state.pins;
      const known = Array.isArray(pins) && pins.length === 2 && pins.every(bit => bit === 0 || bit === 1);
      const low = known && pins[0] === 0 && pins[1] === 0;
      const pinsText = known ? ' · D1/D2 ' + pins.join('/') : '';
      const compatible = state.channel === device.channel && state.durationMs === 750;
      device.ready = false;
      if (compatible) device.paired = true;
      if (!compatible) {
        status.textContent = '固件未确认支持当前通道的 0.75 秒点动。';
      } else if (state.state === 'busy' || state.state === 'running') {
        status.textContent = device.label + ' · 电机忙' + pinsText;
      } else if (state.state === 'pins_not_idle' || state.code === 'PINS_NOT_IDLE' || (known && !low)) {
        needsIdlePins = true;
        status.textContent = device.label + ' · 空闲引脚电平异常' + pinsText + '，请现场确认停车。';
      } else if ((!known && pins !== undefined) || (needsIdlePins && !known)) {
        status.textContent = device.label + ' · 未取得有效的 D1/D2 空闲回读，点动已禁用。';
      } else {
        device.ready = state.ready === true;
        if (device.ready && low) needsIdlePins = false;
        status.textContent = device.ready ? device.label + ' · 控制就绪' + pinsText
          : (state.error || '转臂控制器未就绪。') + pinsText;
      }
    } catch (error) {
      if (device !== target || checkId !== checking) return;
      device.ready = false;
      if (error.code === 'NOT_PAIRED' || error.code === 'PAIR_MISMATCH') device.paired = false;
      status.textContent = error.name === 'TimeoutError' ? '转臂控制器应答超时。'
        : error instanceof TypeError ? '本机转臂桥接服务未连接。' : error.message;
    }
    buttons();
    if (!device.ready) retryTimer = setTimeout(() => check(device), 6000);
  }

  function show(source, live, host) {
    const channel = { 'xiao-wifi': 'wifi', 'ov3660-usb': 'usb' }[source];
    if (target && target.source === source && target.live === live && target.host === host) return;
    clearTimeout(retryTimer);
    target = {
      source, live, host, channel, ready: false, paired: false,
      label: channel === 'wifi' ? 'Wi-Fi' : 'USB',
      query: channel === 'wifi' ? '?' + new URLSearchParams({ channel, address: host || '' }) : '',
    };
    group.hidden = !channel;
    buttons();
    if (!pending) report('');
    status.textContent = live ? '正在检查转臂控制器…' : '等待 XIAO 画面';
    if (channel && live) void check(target);
  }

  function verifyIdlePins() {
    needsIdlePins = true;
    if (!target?.live || !target.channel) return;
    target.ready = false;
    buttons();
    status.textContent = target.label + ' · 正在复查 D1/D2 空闲电平…';
    void check(target);
  }

  async function act(pairing) {
    const device = target;
    if (pending || group.hidden || (pairing ? pair.hidden : !device?.ready)) return;
    pending = true;
    buttons();
    report(pairing ? '正在通过 USB 配对…' : device.label + ' · 等待点动回执…');
    try {
      if (pairing) {
        const result = await request('/motor/pair', {});
        if (result.paired !== true) throw new Error('未收到配对确认。');
        report('USB 配对完成。');
        if (target.channel === 'wifi' && target.live) void check(target);
      } else {
        const result = await request('/motor/test' + device.query, { requestId: crypto.randomUUID() });
        if (result.started !== true || result.stopped !== true || result.durationMs !== 750) {
          throw new Error('未收到完整启停回执，请查看转臂。');
        }
        const hasLevels = result.run !== undefined || result.stop !== undefined;
        const run = Array.isArray(result.run) ? result.run.join('/') : '未知';
        const stop = Array.isArray(result.stop) ? result.stop.join('/') : '未知';
        const levels = hasLevels ? 'D1/D2 启动 ' + run + '，停止 ' + stop + '。' : '';
        const abnormal = result.levelsOk === false || (hasLevels && (run !== '1/1' || stop !== '0/0'));
        report(device.label + ' · 已收到固件启停回执。'
          + (abnormal ? '引脚电平异常，请现场确认停车。' : '') + levels);
        if (abnormal) verifyIdlePins();
      }
    } catch (error) {
      const unavailable = error instanceof TypeError || error.name === 'TimeoutError' || error instanceof SyntaxError;
      report(unavailable ? (pairing ? '未收到配对回执。' : '未收到完整启停回执，请查看转臂。') : error.message);
      if (!pairing && (error.code === 'PINS_NOT_LOW' || error.code === 'PINS_NOT_IDLE')) {
        verifyIdlePins();
      } else if (!pairing && target === device) {
        device.ready = false;
        void check(device);
      }
    } finally {
      pending = false;
      buttons();
    }
  }

  test.addEventListener('click', event => { if (event.detail < 2) void act(false); });
  test.addEventListener('keydown', event => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
  });
  pair.addEventListener('click', event => { if (event.detail < 2) void act(true); });
  return { show };
}

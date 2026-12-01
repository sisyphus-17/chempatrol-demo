const pointToken = /p\d+|(?:第)?\d+(?:号)?(?:个)?(?:巡检)?点/g;
const pointRoute = /^(?:(?:让|叫)?小车)?(?:按(?:照)?(?:点序|顺序)?|依次|巡检|先走|先|走)?(?:#(?:然后|再到|到|再|接着|最后)?){6}(?:的?(?:顺序|点序))?(?:去?巡检|走|跑)?(?:一圈)?$/;

export function interpretPatrolMessage(input) {
  const text = input.normalize('NFKC').toLowerCase().replace(/\s/g, '')
    .replace(/^请/, '').replace(/[。.!！?？]+$/, '');
  if (/^(?:让小车|小车)?(?:立即|马上|现在|直接)?发车(?:行驶)?$/.test(text)) return {action:/[?？]/.test(input) ? 'help' : 'dispatch'};
  if (/^(?:确认发车|确认执行|开始执行)$/.test(text)) return {action:'confirm'};
  if (/^(?:取消|取消计划|取消发车|暂不发车)$/.test(text)) return {action:'cancel'};
  if (/^(?:让小车|小车)?(?:立即|马上|现在)?(?:停车|停一下|停下|停止任务|停止巡检|停止|停)$/.test(text)) return {action:'stop'};
  if (/^(?:看看|查一下|查询|查)?(?:小车状态|小车到哪了|现在到哪了|到哪了|现在什么状态|当前状态|任务状态|状态|巡检进度|现在进度|进度|停稳了吗|停车了吗|跟踪状态|为什么没有跟踪|为什么没有追踪)$/.test(text)) return {action:'status'};

  const destination = /^(?:(?:让|请让)?小车)?(?:前往|去|到|开到|开往|导航到)(p[1-6]|(?:第)?[1-6](?:号)?(?:个)?(?:巡检)?点)(?:[,，]?(?:后)?(?:停下|停稳|停车))?$/.exec(text);
  if (destination) return {action:'plan', stationTarget:'P' + destination[1].match(/[1-6]/)[0]};
  if (/^(?:(?:让|请让)?小车)?(?:前往|去|到|开到|开往|导航到)p\d+$/.test(text)) {
    return {action:'invalid', message:'请选择已登记的 P1 到 P6，例如「前往 P5」。'};
  }

  const ending = /[,，;；。]?(?:然后|并且|并|最后|结束后|巡检后)?(回到起点|返回起点|停在(?:最后(?:一个)?(?:巡检)?[点站]|终点|p\d+))$/.exec(text);
  const route = (ending ? text.slice(0, ending.index) : text).replace(/[:：]/g, '');
  const finishMode = ending ? ending[1].startsWith('停') ? 'last' : 'return' : undefined;
  const finalStation = ending?.[1].match(/p\d+$/)?.[0].toUpperCase();
  if (/^(?:让小车|给我|帮我)?(?:开始巡检|按当前点序巡检|按当前路线巡检|(?:六点)?巡检(?:一圈)?|巡检6个点|走一圈|跑一圈)$/.test(route)) {
    return {action:'plan', finishMode, finalStation};
  }

  const mentions = [...route.matchAll(pointToken)];
  if (!mentions.length) return {action:'help'};
  const order = mentions.map(([point]) => 'P' + Number(point.match(/\d+/)[0]));
  const routeShape = route.replace(pointToken, '#').replace(/[,，、→>－\-]/g, '');
  if (order.length !== 6 || new Set(order).size !== 6 || order.some(id => !/^P[1-6]$/.test(id))) {
    return {action:'invalid', message:'请依次给出 P1 到 P6，每个点填写一次。'};
  }
  if (!pointRoute.test(routeShape)) {
    return {action:'invalid', message:'请单独给出巡检顺序，例如「按 P3、P6、P4、P1、P5、P2 巡检一圈」。'};
  }
  return {action:'plan', order, finishMode, finalStation};
}

export function bindPatrolConversation(panel, actions) {
  const button = document.querySelector('[data-chat-open]');
  const find = key => panel.querySelector('[data-chat="' + key + '"]');
  const form = find('form'), input = find('input'), log = find('log');
  const confirm = find('confirm'), cancel = find('cancel');
  let pending = null, waitingForStop = null, waitingForArrival = null;
  let waitingForMotion = null;

  function append(role, text) {
    const message = document.createElement('div');
    const name = document.createElement('strong');
    const content = document.createElement('p');
    message.className = 'patrol-chat-message';
    message.dataset.speaker = role;
    name.textContent = role === 'operator' ? '你' : 'MANI';
    content.textContent = text;
    message.append(name, content);
    log.append(message);
    if (log.childElementCount > 32) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  const say = text => append('mani', text);
  function clearPlan() {
    pending = null;
    confirm.hidden = cancel.hidden = true;
  }

  function open(value) {
    panel.hidden = !value;
    button.setAttribute('aria-expanded', String(value));
    if (value) {
      log.scrollTop = log.scrollHeight;
      input.focus();
    } else {
      clearPlan();
      button.focus();
    }
  }

  async function submit(text) {
    const value = text.trim();
    if (!value) return;
    append('operator', value);
    const command = interpretPatrolMessage(value);
    const snapshot = actions.snapshot();
    switch (command.action) {
      case 'status':
        say(snapshot.status);
        return;
      case 'stop':
        clearPlan();
        if (!snapshot.canStop) {
          say(snapshot.status);
          return;
        }
        waitingForArrival = waitingForMotion = null;
        waitingForStop = snapshot.runId || true;
        say('已请求停车，正在等底盘确认。');
        await actions.stop();
        return;
      case 'cancel':
        if (pending) {
          clearPlan();
          say('已取消待确认的巡检计划。');
        } else {
          say(snapshot.canStop ? '任务已在执行。发送「停车」可停止任务。' : '当前没有待确认的巡检计划。');
        }
        return;
      case 'dispatch':
      case 'confirm': {
        const request = pending || (command.action === 'dispatch' && snapshot.canPlan ? snapshot.plan : null);
        clearPlan();
        if (command.action === 'dispatch' && !snapshot.canPlan) {
          say(snapshot.status);
        } else if (!request) {
          say('请先给出巡检任务，我会列出路线供你确认。');
        } else if (!snapshot.canPlan) {
          say('小车当前无法发车。' + snapshot.status);
        } else {
          say('正在向巡检服务提交任务。');
          const receipt = await actions.start(request);
          if (receipt) {
            const result = actions.snapshot();
            if (result.active && result.runId === receipt.runId) {
              waitingForMotion = receipt.runId;
              if (request.stationTarget) waitingForArrival = receipt.runId;
            }
            say(result.status);
          } else say('工作台尚未收到发车确认，请查看任务状态。');
        }
        return;
      }
      case 'plan': {
        clearPlan();
        if (!snapshot.canPlan) {
          say('当前无法准备发车。' + snapshot.status);
          return;
        }
        if (command.stationTarget) {
          pending = {stationTarget:command.stationTarget,finishMode:'last'};
          say('从当前位置前往 ' + command.stationTarget + '，到点停车。发送「发车」即确认本次路线净空并启动巡检。');
          confirm.hidden = cancel.hidden = false;
          return;
        }
        const stationOrder = command.order || snapshot.plan.stationOrder;
        const finishMode = command.finishMode || snapshot.plan.finishMode;
        if (command.finalStation && stationOrder?.at(-1) !== command.finalStation) {
          say('请给出以 ' + command.finalStation + ' 为最后一站的六点顺序，然后确认发车。');
          return;
        }
        pending = {finishMode, ...(stationOrder ? {stationOrder} : {})};
        const route = stationOrder ? stationOrder.join(' → ') : '从当前位置自动接入六点路线';
        const finish = finishMode === 'last' ? '停在最后一个巡检点' : '返回出发位置';
        say(route + '。完成后' + finish + '。发送「发车」即确认本次路线净空并启动巡检。');
        confirm.hidden = cancel.hidden = false;
        return;
      }
      case 'invalid':
        clearPlan();
        say(command.message);
        return;
      default:
        clearPlan();
        say('试试「前往 P5」「巡检一圈」「到哪了」或「停车」。');
    }
  }

  button.addEventListener('click', () => open(panel.hidden));
  find('close').addEventListener('click', () => open(false));
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      open(false);
    }
  });
  panel.addEventListener('click', event => {
    const command = event.target.closest('[data-chat-command]')?.dataset.chatCommand;
    if (command) void submit(command);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (input.value.trim()) {
      const value = input.value;
      input.value = '';
      void submit(value);
    }
  });

  return {
    sync(snapshot) {
      if (!snapshot.canPlan && pending) clearPlan();
      if (waitingForMotion && snapshot.runId===waitingForMotion && Number.isFinite(snapshot.departureToMotionMs)) {
        say('已测得车轮移动，距提交发车 ' + (snapshot.departureToMotionMs/1000).toFixed(1) + ' 秒。');
        waitingForMotion = null;
      }
      if (!snapshot.online || snapshot.stopping || snapshot.active) return;
      waitingForMotion = null;
      if (waitingForStop === true || (snapshot.runId && [waitingForStop,waitingForArrival].includes(snapshot.runId))) {
        say(snapshot.status);
      }
      waitingForStop = waitingForArrival = null;
    }
  };
}

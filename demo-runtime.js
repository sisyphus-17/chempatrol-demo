(() => {
  const request = window.fetch.bind(window);
  const siteRoot = new URL("./", document.currentScript.src);
  const reply = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  let projectData;
  let fixture;
  const sequence = { value: 1 };
  function sample(definition, index, secondsAgo = 0) {
    const now = Date.now() - secondsAgo * 1000;
    const drift = Number(definition.drift) || 0;
    const base = Number(definition.base) || 0;
    const value = Math.round((base + drift * Math.sin(now / 18000 + index)) * 100) / 100;
    return { tag: definition.tag, value, unit: definition.unit, observedAt: now,
      receivedAt: now, quality: 'good', reason: '' };
  }
  async function demoState() {
    projectData ||= request(new URL('assets/project-data.json', siteRoot)).then(response => response.json());
    const data = await projectData;
    const now = Date.now();
    fixture ||= {
      revision: 1,
      platform: { version: 2, overrides: {}, orders: [], actions: [], events: [] },
      alarms: data.alarms.map(a => ({ ...a, sourceState: a.state, processingRound: 0, retestHistory: [] })),
      inspections: { version: 2, plans: [], tasks: [], overrides: {} },
      tasks: data.tasks.map(t => ({ ...t, sourceProgress: t.progress, results: [], recorded: 0, abnormal: 0, remaining: t.checkpoints.length })),
      bindings: [],
    };
    const config = { mode: 'simulated', endpoint: '', interval: 1000, staleAfter: 10000, autoStart: true };
    const points = {};
    const histories = {};
    data.tags.forEach((tag, index) => {
      const current = sample(tag, index);
      const alarm = Array.isArray(tag.alarm) && (current.value < tag.alarm[0] || current.value > tag.alarm[1]);
      points[tag.tag] = { definition: tag, sample: current, quality: 'good',
        tone: alarm ? 'warning' : 'normal', label: alarm ? '演示越限' : '区间内', usable: true };
      histories[tag.tag] = Array.from({ length: 32 }, (_, frame) => {
        const record = sample(tag, index, (31 - frame) * 8);
        return { at: record.observedAt, value: record.value, quality: 'good' };
      });
    });
    return { business: fixture, collector: {
      snapshotId: sequence.value++, epoch: 'public-demo', points, histories,
      view: { config, scenario: null, running: true, status: 'connected',
        lastSuccess: now, lastAttempt: now, lastError: '', historyError: '',
        acceptedTotal: data.tags.length, rejectedTotal: 0, received: data.tags.length,
        fresh: data.tags.length, expired: 0,
        abnormal: Object.values(points).filter(point => point.tone === 'warning').length,
        logs: [] },
    }, config };
  }
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.startsWith(siteRoot.pathname)
      ? '/' + url.pathname.slice(siteRoot.pathname.length)
      : url.pathname;
    const asset = route.startsWith('/assets/') ? new URL(route.slice(1) + url.search, siteRoot) : url;
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.origin !== location.origin) return reply({ error: '公开演示仅使用站内样例数据。' }, 403);
    if (method !== 'GET' && method !== 'HEAD') return reply({ error: '公开演示为只读。' }, 403);
    if (asset.pathname.endsWith('/campus-v7.1.glb')) {
      const packed = await request(asset.pathname + '.gz');
      if (!packed.ok) return packed;
      return new Response(packed.body.pipeThrough(new DecompressionStream('gzip')), {
        headers: { 'Content-Type': 'model/gltf-binary' },
      });
    }
    if (route === '/api/bootstrap' || route === '/api/state') return reply(await demoState());
    if (route === '/api/history') return reply({
      records: [], epoch: 'public-demo', count: 0, cursor: 0, more: false, limit: 2500, cutoff: 0,
    });
    if (route === '/api/mani/status') return reply({ state: 'stopped', gatewayOnline: false, motionControl: false });
    if (route === '/api/health') return reply({ status: 'ok', mode: 'demonstration', motionControl: false });
    if (route === '/api/rs485/sensors' || route === '/assets/rs485-sensors.json') return reply({ status: 'offline', source: 'demo' });
    if (route.startsWith('/api/')) return reply({ records: [], error: '本功能需要使用本机软件。' });
    if (asset.href !== url.href) return request(
      input instanceof Request ? new Request(asset, input) : asset, init
    );
    return request(input, init);
  };

  // Keep links in the demonstration when a module requires hardware, accounts or local runtime.
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link) return;
    const destination = new URL(link.href, location.href);
    if (destination.origin !== location.origin) return;
    if (/\/(?:mani[^/]*|live|tank-camera|navigation)\.html$/.test(destination.pathname)
        || destination.hash.startsWith('#/ai-modeling')) {
      event.preventDefault();
      const isPatrol = /\/mani[^/]*\.html$/.test(destination.pathname) && !destination.hash.startsWith('#/live');
      location.href = new URL(isPatrol ? 'inspection-demo.html' : 'local-functions.html', siteRoot).href;
    }
  }, true);
})();


// Lightweight global runtime error resilience & bounded diagnostic ring buffer.
const MAX_ENTRIES = 30;
const entries = [];
let bannerEl = null;
let lastShownAt = 0;

function isBenign(message) {
  return !message
    || /ResizeObserver loop (?:completed|limit exceeded)/i.test(message)
    || /AbortError/i.test(message);
}

function record(kind, detail) {
  const entry = {
    at: new Date().toISOString(),
    kind,
    message: String(detail.message || '未知运行时异常').slice(0, 320),
    source: detail.source ? String(detail.source).slice(0, 200) : '',
    line: Number.isFinite(detail.line) ? detail.line : 0,
    col: Number.isFinite(detail.col) ? detail.col : 0,
    stack: detail.stack ? String(detail.stack).slice(0, 1200) : '',
    path: location.pathname + location.hash,
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  return entry;
}

function ensureBanner(entry) {
  const now = Date.now();
  if (now - lastShownAt < 4000 && bannerEl && !bannerEl.hidden) return;
  lastShownAt = now;
  if (!bannerEl) {
    bannerEl = document.createElement('aside');
    bannerEl.id = 'chem-runtime-guard';
    bannerEl.setAttribute('role', 'alert');
    bannerEl.style.cssText = [
      'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483000',
      'max-width:420px', 'padding:12px 14px', 'border-radius:10px',
      'background:rgba(15,23,42,0.95)', 'border:1px solid rgba(248,113,113,0.55)',
      'color:#f1f5f9', 'font:13px/1.45 "Microsoft YaHei",system-ui,sans-serif',
      'box-shadow:0 12px 32px rgba(0,0,0,0.45)', 'display:flex', 'flex-direction:column', 'gap:8px',
    ].join(';');
    const title = document.createElement('strong');
    title.textContent = '界面运行遇到异常（已隔离，未中断监控）';
    title.style.cssText = 'color:#fca5a5;font-size:13px;';
    const msg = document.createElement('div');
    msg.dataset.guardMsg = '';
    msg.style.cssText = 'color:#cbd5e1;word-break:break-word;font-size:12px;';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = '复制诊断';
    copyBtn.style.cssText = 'padding:4px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:rgba(30,41,59,0.9);color:#e2e8f0;cursor:pointer;font-size:12px;';
    copyBtn.onclick = () => {
      const payload = JSON.stringify({ capturedAt: new Date().toISOString(), entries }, null, 2);
      navigator.clipboard?.writeText(payload).then(() => {
        copyBtn.textContent = '已复制';
        setTimeout(() => { copyBtn.textContent = '复制诊断'; }, 1800);
      }).catch(() => {});
    };
    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.textContent = '刷新视图';
    reloadBtn.style.cssText = 'padding:4px 10px;border-radius:6px;border:1px solid rgba(94,234,212,0.45);background:rgba(15,118,110,0.35);color:#ccfbf1;cursor:pointer;font-size:12px;';
    reloadBtn.onclick = () => location.reload();
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '忽略';
    closeBtn.style.cssText = 'padding:4px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.25);background:transparent;color:#94a3b8;cursor:pointer;font-size:12px;';
    closeBtn.onclick = () => { bannerEl.hidden = true; };
    actions.append(copyBtn, reloadBtn, closeBtn);
    bannerEl.append(title, msg, actions);
    document.body?.append(bannerEl);
  }
  const msgEl = bannerEl.querySelector('[data-guard-msg]');
  if (msgEl) msgEl.textContent = entry.message;
  bannerEl.hidden = false;
}

window.addEventListener('error', (event) => {
  const message = event.message || event.error?.message || '';
  if (isBenign(message)) return;
  const entry = record('error', {
    message,
    source: event.filename,
    line: event.lineno,
    col: event.colno,
    stack: event.error?.stack,
  });
  ensureBanner(entry);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const message = typeof reason === 'string' ? reason : (reason?.message || String(reason || ''));
  if (isBenign(message)) return;
  const entry = record('unhandledrejection', {
    message,
    stack: reason?.stack,
  });
  ensureBanner(entry);
});

Object.defineProperty(window, '__chemDiagnostics', {
  configurable: true,
  value: {
    getEntries: () => entries.map(e => ({ ...e })),
    clear: () => { entries.length = 0; if (bannerEl) bannerEl.hidden = true; },
  },
});

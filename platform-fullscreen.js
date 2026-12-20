const buttonSelector = "[data-platform-fullscreen]";
const slotSelector = "[data-platform-fullscreen-slot]";
const coveredClass = "platform-workspace-covered";
const visibilityEvent = "platform-workspace-visibility";
const historyKey = "chemPatrolWorkspace";
const basePath = new URL(".", import.meta.url).pathname;
const workspacePages = new Set([
  "index.html", "mani.html", "live.html", "tank-camera.html", "mani-lap.html", "mani-onboard.html",
  "navigation.html", "mani-tracking.html", "model-browser/index.html",
]);

function workspacePath(url) {
  return url.pathname.slice(basePath.length) || "index.html";
}

function isWorkspace(url) {
  return url.origin === location.origin && url.pathname.startsWith(basePath) && workspacePages.has(workspacePath(url));
}

function createController() {
  const root = document.documentElement;
  const listeners = new Set();
  let frame, selected;

  function cover(show) {
    if (root.classList.contains(coveredClass) === show) return;
    root.classList.toggle(coveredClass, show);
    window.dispatchEvent(new Event(visibilityEvent));
  }

  function notify() {
    for (const render of listeners) render();
  }

  function showWorkspace(url) {
    if (!url) {
      if (!frame) return;
      frame.remove();
      frame = selected = null;
      cover(false);
      return;
    }
    if (selected === url.href && frame?.contentWindow.location.href === url.href) return;
    selected = url.href;
    if (frame) {
      frame.contentWindow.location.replace(url.href);
      frame.focus({preventScroll: true});
      return;
    }
    cover(true);
    frame = document.createElement("iframe");
    frame.className = "platform-workspace-frame";
    frame.title = "化巡智控工作区";
    frame.allow = "fullscreen";
    frame.src = url.href;
    frame.addEventListener("load", notify);
    document.body.append(frame);
    frame.focus({preventScroll: true});
  }

  function restoreWorkspace() {
    const selectedUrl = history.state?.[historyKey];
    const url = selectedUrl && new URL(selectedUrl, location.href);
    if (!url || !isWorkspace(url)) {
      showWorkspace(null);
      return;
    }
    if (document.fullscreenElement) {
      showWorkspace(url);
    } else if (url.href !== location.href) {
      // Reload and cross-document Back can restore the host's history entry
      // after the browser has already ended fullscreen.
      location.replace(url.href);
    }
  }

  function navigate(url, {replace = false} = {}) {
    if ((!document.fullscreenElement && !frame) || !isWorkspace(url)) return false;
    const current = new URL(location.href);
    const isRoot = workspacePath(url) === workspacePath(current) && url.search === current.search;
    if (isRoot && !frame && url.pathname === current.pathname) return false;
    if (frame && selected === url.href && frame.contentWindow.location.href === url.href) return true;

    const state = {...history.state};
    delete state[historyKey];
    const write = replace ? history.replaceState.bind(history) : history.pushState.bind(history);
    if (isRoot) {
      write(state, "", current.pathname + current.search + url.hash);
      showWorkspace(null);
      if (current.hash !== location.hash) {
        window.dispatchEvent(new HashChangeEvent("hashchange", {oldURL: current.href, newURL: location.href}));
      }
    } else {
      state[historyKey] = url.href;
      write(state, "");
      showWorkspace(url);
    }
    return true;
  }

  function handleFullscreenChange() {
    if (!document.fullscreenElement && frame) {
      let targetHref = selected;
      try {
        if (frame.contentWindow?.location?.href) targetHref = frame.contentWindow.location.href;
      } catch {}
      const targetUrl = targetHref ? new URL(targetHref, location.href) : null;
      const currentUrl = new URL(location.href);
      const isRootDoc = targetUrl && workspacePath(targetUrl) === workspacePath(currentUrl) && targetUrl.search === currentUrl.search;
      showWorkspace(null);
      if (targetUrl && isWorkspace(targetUrl)) {
        if (isRootDoc) {
          if (currentUrl.hash !== targetUrl.hash) location.hash = targetUrl.hash;
        } else {
          location.replace(targetUrl.href);
          return;
        }
      }
    }
    notify();
  }

  window.addEventListener("popstate", restoreWorkspace);
  window.addEventListener("pageshow", restoreWorkspace);
  document.addEventListener("fullscreenchange", handleFullscreenChange);
  if (history.state?.[historyKey] && window === window.top) restoreWorkspace();
  return {
    get active() { return !!document.fullscreenElement; },
    get workspaceFrame() { return frame; },
    notify,
    async toggle() {
      return document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
    },
    navigate, listeners,
  };
}

function parentController() {
  if (window.parent === window) return null;
  try { return window.parent.__chemPatrolWorkspace; }
  catch { return null; }
}

const inheritedController = parentController();
const controller = inheritedController || createController();
window.__chemPatrolWorkspace = controller;

export function navigatePlatform(href, options = {}) {
  const url = new URL(href, location.href);
  if (controller.navigate(url, options)) return;
  if (options.replace) location.replace(url.href);
  else location.assign(url.href);
}

function createFullscreenButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "platform-fullscreen-button";
  button.setAttribute("data-platform-fullscreen", "");
  const icon = document.createElement("span");
  icon.className = "platform-fullscreen-icon";
  icon.setAttribute("aria-hidden", "true");
  for (let corner = 0; corner < 4; corner++) icon.append(document.createElement("i"));
  button.append(icon);
  return button;
}

function visibleSlot(doc) {
  return [...doc.querySelectorAll(slotSelector)].find(slot => {
    const parent = slot.parentElement;
    return parent.getClientRects().length > 0 && doc.defaultView.getComputedStyle(parent).visibility === "visible";
  });
}

if (inheritedController?.workspaceFrame?.contentWindow === window) {
  document.documentElement.classList.add("platform-fullscreen-dock");
  inheritedController.notify();
  new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(node =>
      node.nodeType === 1 && (node.matches(slotSelector) || node.querySelector(slotSelector))))) {
      inheritedController.notify();
    }
  }).observe(document.body, {childList: true, subtree: true});
  window.addEventListener("hashchange", () => requestAnimationFrame(inheritedController.notify));
}

if (!inheritedController) {
  const button = createFullscreenButton();
  const desktop = window.matchMedia("(min-width: 1000px)");
  document.documentElement.classList.add("platform-fullscreen-root");

  function updateButton() {
    const active = controller.active;
    const text = active ? "退出全屏" : "进入全屏";
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-label", text);
    button.title = text;
    const slot = !document.documentElement.classList.contains(coveredClass) && visibleSlot(document);
    const overviewSlot = slot && slot.closest(".overview-screen > .topbar");
    if (desktop.matches && !overviewSlot) {
      button.classList.add("platform-fullscreen-floating");
      if (button.parentElement !== document.body) document.body.append(button);
      return;
    }

    const mount = slot || document.body;
    button.classList.toggle("platform-fullscreen-floating", !slot);
    if (button.parentElement !== mount) mount.append(button);

    const frame = controller.workspaceFrame;
    const childDocument = frame?.contentDocument;
    const childSlot = childDocument?.documentElement.classList.contains("platform-fullscreen-dock") && visibleSlot(childDocument);
    if (!slot && childSlot) {
      const frameRect = frame.getBoundingClientRect();
      const slotRect = childSlot.getBoundingClientRect();
      button.style.setProperty("--fullscreen-top", (frameRect.top + slotRect.top) + "px");
      button.style.setProperty("--fullscreen-right", (window.innerWidth - frameRect.left - slotRect.right) + "px");
    } else {
      button.style.removeProperty("--fullscreen-top");
      button.style.removeProperty("--fullscreen-right");
    }
  }

  controller.listeners.add(updateButton);
  new MutationObserver(records => {
    if (!button.isConnected || records.some(record => [...record.addedNodes].some(node =>
      node.nodeType === 1 && (node.matches(slotSelector) || node.querySelector(slotSelector))))) updateButton();
  }).observe(document.body, {childList: true, subtree: true});
  window.addEventListener(visibilityEvent, updateButton);
  window.addEventListener("resize", updateButton);
  window.addEventListener("hashchange", () => requestAnimationFrame(updateButton));
  window.addEventListener("pagehide", () => controller.listeners.delete(updateButton));
  window.addEventListener("pageshow", () => {
    controller.listeners.add(updateButton);
    updateButton();
  });
  updateButton();
}

document.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest(buttonSelector);
  if (button) {
    event.preventDefault();
    controller.toggle().catch(() => {
      const message = "当前浏览器窗口未能开启全屏";
      button.title = message;
      const toast = document.querySelector("#toast");
      if (toast) {
        toast.textContent = message;
        toast.classList.add("show");
        setTimeout(() => { if (toast.textContent === message) toast.classList.remove("show"); }, 3000);
      }
    });
    return;
  }
  const link = event.target.closest("a[href]");
  if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
  const url = new URL(link.href, location.href);
  const sameDocument = url.pathname === location.pathname && url.origin === location.origin && url.search === location.search;
  if (sameDocument && inheritedController?.workspaceFrame?.contentWindow !== window) return;
  if (controller.navigate(url)) event.preventDefault();
});

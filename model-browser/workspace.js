import {bindProcessMap} from "../plant-process-map.js";
import {bindProjection} from "./framing.js";
import {mountBaseExplorer} from "./base-explorer.js";

export function mountWorkspace(api, replayGrowth, metadata, inspect) {
  const get = selector => document.querySelector(selector);
  const header = get("header"), bar = get("#browser-modebar"), sidebar = get("#browser-sidebar");
  const tools = get(".tools"), label = get("#view-label"), tabs = bar.querySelector('[role="tablist"]');
  const collapse = get("#browser-collapse"), fullscreen = get("#browser-fullscreen");
  const more = document.createElement("details");
  more.className = "workspace-tools";
  const summary = document.createElement("summary");
  summary.textContent = "视图工具";
  const panel = document.createElement("div");
  panel.className = "workspace-tool-panel";
  const actions = document.createElement("div");
  actions.className = "workspace-tool-actions";
  const replay = document.createElement("button");
  replay.id = "model-build-replay";
  replay.type = "button";
  replay.textContent = "重播构建动画";
  replay.addEventListener("click", () => {
    more.open = false;
    summary.focus({preventScroll: true});
    replayGrowth();
  });
  const process = document.createElement("button");
  process.type = "button"; process.id = "browser-process-map"; process.textContent = "工艺流程";
  actions.append(process,replay);
  const removeProcess = bindProcessMap(process,metadata,inspect,() =>
    ["butadiene","bdclose","bdwalk","fieldbd"].includes(api.currentView) ? "BD01" : "SOAP");
  panel.append(actions);
  more.append(summary, panel);
  const media = matchMedia("(min-width: 820px)");
  const placements = new Map();
  function move(node, parent, before = null) {
    const marker = document.createComment("desktop workspace");
    node.before(marker);
    placements.set(node, marker);
    parent.insertBefore(node, before);
  }
  function refreshTabs() {
    for (const button of tabs.querySelectorAll('[role="tab"]')) {
      button.tabIndex = button.getAttribute("aria-selected") === "true" ? 0 : -1;
      button.setAttribute("aria-controls", sidebar.id);
    }
    collapse.setAttribute("aria-expanded", String(collapse.getAttribute("aria-pressed") !== "true"));
    collapse.title = collapse.textContent;
    label.title = label.textContent;
  }
  function setLayout() {
    if (media.matches && !placements.size) {
      move(bar, header);
      move(label, bar, fullscreen);
      move(tools, bar, fullscreen);
      tools.append(more);
      for (const key of ["roof", "walls", "isolate", "walk", "quality"]) move(get("#"+key), actions);
      move(get(".hint"), panel);
      move(get("#status"), panel);
      const weather = get(".plant-weather-status");
      if (weather) move(weather, document.body);
      document.body.classList.add("viewer-workspace");
    } else if (!media.matches && placements.size) {
      document.body.classList.remove("viewer-workspace");
      for (const [node, marker] of [...placements].reverse()) marker.replaceWith(node);
      placements.clear();
      more.remove();
      more.open = false;
    }
    refreshTabs();
  }
  function tabKey(event) {
    const tab = event.target.closest('[role="tab"]');
    const buttons = [...tabs.querySelectorAll('[role="tab"]')];
    if (!tab || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const index = buttons.indexOf(tab);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
    buttons[next].click();
  }
  function outside(event) {
    if (more.open && !more.contains(event.target)) more.open = false;
  }
  function escape(event) {
    if (event.key === "Escape" && more.open) {
      event.preventDefault();
      event.stopPropagation();
      more.open = false;
      summary.focus();
    }
  }
  const observer = new MutationObserver(refreshTabs);
  observer.observe(tabs, {subtree: true, attributes: true, attributeFilter: ["aria-selected"]});
  observer.observe(collapse, {attributes: true, attributeFilter: ["aria-pressed"]});
  observer.observe(label, {childList: true, characterData: true, subtree: true});
  sidebar.setAttribute("aria-label", "三维浏览目录");
  collapse.setAttribute("aria-controls", sidebar.id);
  setLayout();
  const releaseExplorer = mountBaseExplorer(api, bar, label);
  const releaseProjection = bindProjection(api);
  tabs.addEventListener("keydown", tabKey);
  document.addEventListener("pointerdown", outside);
  document.addEventListener("keydown", escape);
  media.addEventListener("change", setLayout);
  return () => {
    observer.disconnect();
    removeProcess();
    releaseExplorer();
    releaseProjection();
    tabs.removeEventListener("keydown", tabKey);
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("keydown", escape);
    media.removeEventListener("change", setLayout);
  };
}

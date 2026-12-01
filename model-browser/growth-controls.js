export function createGrowthControls({canvas, motion, toggle, finish, panel}) {
  const host = panel || document.body;
  const replay = panel ? panel.querySelector("[data-overview-replay]") : document.querySelector("#model-build-replay");
  const menu = replay?.closest("details");
  const play = document.createElement("button"), skip = document.createElement("button");
  play.type = skip.type = "button";
  play.id = "model-build-toggle";
  skip.id = "model-build-skip";
  play.setAttribute("aria-keyshortcuts", "Space");
  skip.setAttribute("aria-keyshortcuts", "Escape");
  skip.textContent = "跳过构建";
  if (panel) { play.id = "overview-build-toggle"; skip.id = "overview-build-skip"; }
  replay?.before(play, skip);
  const events = new AbortController(), options = {signal: events.signal};
  function update(paused) {
    play.textContent = paused ? "继续构建" : "暂停构建";
    play.setAttribute("aria-pressed", String(paused));
  }
  update(false);
  play.addEventListener("click", toggle, options);
  skip.addEventListener("click", () => {
    if (menu) menu.open = false;
    finish();
  }, options);
  if (!panel) window.addEventListener("pointerdown", event => {
    if (event.target === canvas) return;
    if (menu?.contains(event.target)) {
      const action = event.target.closest("button");
      if (!action || action === play || action === skip || action === replay) return;
    }
    finish();
  }, {capture: true, passive: true, ...options});
  function key(event) {
    const surface = event.target === canvas || (!panel && ["BODY","HTML","IFRAME"].includes(event.target?.tagName));
    if (panel && !surface && !(event.key === "Escape" && menu?.contains(event.target))) return;
    if (!panel && event.currentTarget !== window && !surface) return;
    if (event.key === "Escape" || (surface && event.code === "Space")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) event.key === "Escape" ? finish() : toggle();
    }
  }
  (panel || window).addEventListener("keydown", key, {capture: true, ...options});
  if (!panel && window.frameElement) window.parent.addEventListener("keydown", key, {capture: true, ...options});
  motion.addEventListener("change", event => { if (event.matches) finish(); }, options);
  host.classList.add("model-assembling");
  function dispose() {
    events.abort();
    const restore = document.activeElement === skip || document.activeElement === play;
    play.remove();
    skip.remove();
    host.classList.remove("model-assembling");
    if (restore) menu?.querySelector("summary")?.focus({preventScroll: true});
  }
  return {update, dispose};
}

// Keep the dashboard's native campus visible while its surroundings load.
import {createParkEntry} from "./model-browser/park-entry.js";
import {overviewPixelRatio, updateOverviewDepth} from "./overview-framing.js";
import {createCampusSurvey, distantCampusOrbit} from "./campus-survey.js";
import {createPlantAtmosphere} from "./plant-atmosphere.js";
import {Fog, Frustum, Matrix4, Sphere, toHalfFloat} from "./assets/overview-lighting-math.js";

export function createOverviewScene({three, scene, camera, controls, renderer, lighting, backdrop, getRoot, getProduction, getView}) {
  const types = {...three, Fog, Frustum, Matrix4, Sphere, DataUtils: {toHalfFloat},
    DynamicDrawUsage: renderer.getContext().DYNAMIC_DRAW};
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "全厂空间总览，拖动旋转，滚轮缩放");

  const viewer = {scene, camera, renderer, lighting, get root() { return getRoot(); },
    get currentView() { return getView(); }, report: {get ready() { return !!getRoot(); }}};
  let park, dirty = true, nextFrame = false, lastDraw = -Infinity;
  let warming = false, preparation;
  const atmosphere = createPlantAtmosphere({
    three: types, scene, renderer, camera, lighting, getRoot, viewport: canvas.parentElement,
    requestRender() { dirty = nextFrame = true; },
    statusAfter: document.querySelector("#scene-description"),
  });
  const orbitDistance = () => controls?.getDistance() ?? camera.position.length();
  const survey = createCampusSurvey(types, scene, () => { renderer.shadowMap.needsUpdate = true; },
    wide => distantCampusOrbit(wide, orbitDistance()));
  const invalidate = () => { dirty = true; };
  function setBackdrop(visible) {
    for (const object of backdrop) object.visible = visible;
  }
  function enter() {
    invalidate();
    if (park) return;
    park = createParkEntry(types, viewer, () => setBackdrop(false), () => { renderer.shadowMap.needsUpdate = true; });
    park.preloadDaylight();
  }
  function leave() {
    // A completed perimeter can be reused on the next visit.
    if (park && park.root?.parent !== scene) {
      park.dispose();
      park = null;
      setBackdrop(true);
    }
  }
  function prepareRoot() {
    if (!getRoot() || preparation) return preparation;
    enter();
    warming = true;
    preparation = (async () => {
      await Promise.all([park?.preloadDaylight(), atmosphere.prepareOpening()]);
      park?.syncLighting(true);
      park?.update(getProduction()?.timeSeconds ?? 0, false);
      await atmosphere.warmPrograms({outdoor: true, ready: true, district: park?.root, shadowKey: getView()});
    })().catch(error => console.warn("厂区总览材质预热失败", error)).finally(() => {
      warming = false;
      dirty = nextFrame = true;
    });
    return preparation;
  }
  function render(now, active, selected) {
    nextFrame = false;
    if (getRoot() && !preparation) prepareRoot();
    if (warming) return;
    const ratio = overviewPixelRatio(canvas.clientWidth, canvas.clientHeight, devicePixelRatio);
    if (renderer.getPixelRatio() !== ratio) {
      renderer.setPixelRatio(ratio);
      invalidate();
    }
    updateOverviewDepth(camera, orbitDistance());
    const production = getProduction();
    const parkFrame = production && park?.update(production.timeSeconds, false);
    const weatherFrame = atmosphere.update(now);
    if (!active && !selected && !parkFrame && !weatherFrame && !dirty && !renderer.shadowMap.needsUpdate && now - lastDraw < 1000) {
      atmosphere.drawPrecipitation(now, true);
      return;
    }
    dirty = false;
    lastDraw = now;
    const root = getRoot();
    park?.syncLighting(true);
    atmosphere.render(now, { outdoor: true, ready: !!root, district: park?.root, shadowKey: getView() },
      () => survey.render(root, camera, !selected, () => renderer.render(scene, camera)));
  }
  const panel = canvas.closest(".twin-panel") || canvas.parentElement;
  const baseLink = document.createElement("a");
  baseLink.className = "plant-base-link";
  baseLink.textContent = "基地全景 ↗";
  baseLink.href = "#/twin/view/refineryBase";
  baseLink.title = "浏览兰州西固炼化基地扩展示意、双产线和铁路装卸区";
  panel.querySelector("#overview-process-map")?.before(baseLink);
  const markersEl = panel.querySelector("#markers");
  const cockpitEl = panel.closest(".cockpit") || document;
  function syncMarkerClip() {
    if (!markersEl) return;
    const bounds = panel.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const box = sel => {
      const r = cockpitEl.querySelector(sel)?.getBoundingClientRect();
      return r?.width && r.height ? r : null;
    };
    const lc = box(".left-column"), rc = box(".right-column");
    const kpis = box(".kpis"), bottom = box(".bottom-grid");
    const left = lc && lc.right > bounds.left + 40 && lc.right < bounds.left + bounds.width * .45 ? Math.max(0, Math.round(lc.right - bounds.left + 6)) : 0;
    const right = rc && rc.left < bounds.right - 40 && rc.left > bounds.left + bounds.width * .55 ? Math.max(0, Math.round(bounds.right - rc.left + 6)) : 0;
    const top = kpis && kpis.bottom > bounds.top + 40 && kpis.bottom < bounds.top + bounds.height * .4 ? Math.max(0, Math.round(kpis.bottom - bounds.top + 6)) : 0;
    const bottomInset = bottom && bottom.top < bounds.bottom - 40 && bottom.top > bounds.top + bounds.height * .5 ? Math.max(0, Math.round(bounds.bottom - bottom.top + 6)) : 0;
    markersEl.style.clipPath = left || right || top || bottomInset ? `inset(${top}px ${right}px ${bottomInset}px ${left}px round 10px)` : "";
  }
  const markerObserver = markersEl ? new ResizeObserver(syncMarkerClip) : null;
  if (markerObserver) { markerObserver.observe(panel); syncMarkerClip(); }
  const input = new AbortController();
  for (const event of ["click", "input", "change", "keydown"]) panel.addEventListener(event, invalidate, {capture: true, signal: input.signal});
  window.addEventListener("pagehide", event => {
    if (!event.persisted) {
      input.abort();
      markerObserver?.disconnect();
      baseLink.remove();
      park?.dispose();
      survey.dispose();
      atmosphere.dispose();
    }
  });
  function restoreGraphics() {
    atmosphere.restoreGraphics();
    lighting.sun.shadow.needsUpdate = true;
    dirty = nextFrame = true;
  }
  return {enter, leave, render, invalidate, prepareRoot, restoreGraphics, get wantsFrame() { return nextFrame; }};
}


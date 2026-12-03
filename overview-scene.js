// Keep the dashboard's native campus visible while its surroundings load.
import {createParkEntry} from "./model-browser/park-entry.js";
import {overviewPixelRatio, updateOverviewDepth} from "./overview-framing.js";
import {createCampusSurvey} from "./campus-survey.js";
import {createPlantAtmosphere} from "./plant-atmosphere.js?v=public-night-2";
import {Fog, toHalfFloat} from "./assets/overview-lighting-math.js";

export function createOverviewScene({three, scene, camera, controls, renderer, lighting, backdrop, getRoot, getProduction, getView}) {
  const types = {...three, Fog, DataUtils: {toHalfFloat},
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
  // These radii match the existing detail transition at the home view's 36-degree elevation.
  // Changing pitch alone should keep the same geometry on screen.
  const survey = createCampusSurvey(types, scene, () => { renderer.shadowMap.needsUpdate = true; },
    wide => orbitDistance() > (wide ? 130 : 160));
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
  const input = new AbortController(), panel = canvas.closest(".twin-panel") || canvas.parentElement;
  for (const event of ["click", "input", "change", "keydown"]) panel.addEventListener(event, invalidate, {capture: true, signal: input.signal});
  window.addEventListener("pagehide", event => {
    if (!event.persisted) {
      input.abort();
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


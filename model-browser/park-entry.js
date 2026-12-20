import {baseViews} from './district/base-layout.js';
import {readLighting, useParkLighting} from './district/lighting.js';

// Load daylight alongside the native campus. The perimeter geometry can then
// join the opening in small batches without changing the lighting mid-frame.
export function createParkEntry(three, viewer, onReady, redraw) {
  viewer.camera.far = 16500;
  viewer.camera.updateProjectionMatrix();
  if (viewer.controls) viewer.controls.maxDistance = 10500;
  const abort = new AbortController(), {signal} = abort;
  let park, arrivingPark, lighting, pendingImages, daylightRequest;
  let started = false, nextFrame = 0;

  function releaseImages(images) {
    for (const texture of Object.values(images)) {
      texture.dispose();
      texture.image?.close?.();
    }
  }
  function preloadDaylight() {
    if (!daylightRequest && !signal.aborted) {
      // Parse the park modules while the native campus is decoding.
      import('./district/runtime.js').catch(() => {});
      daylightRequest = readLighting(three, signal).then(images => {
        if (signal.aborted) { releaseImages(images); return; }
        pendingImages = images;
        if (viewer.report.ready) redraw();
      }).catch(error => { if (!signal.aborted) console.warn('园区日景贴图读取失败', error); });
    }
    return daylightRequest;
  }
  function syncLighting(exterior) {
    if (signal.aborted) return;
    if (exterior) {
      preloadDaylight();
      if (!lighting && viewer.root) lighting = useParkLighting(three, viewer);
      if (lighting && pendingImages) {
        lighting.installImages(pendingImages);
        pendingImages = null;
      }
    }
    // A camera cut can request an immediate draw between two traffic ticks.
    park?.syncView();
    lighting?.sync(exterior, viewer.currentView);
  }
  async function prepareOpening() {
    // On a cold network the entire campus animation can finish before the
    // extension arrives. Start wide shots with both areas on the same clock.
    const destination = new URLSearchParams(location.search).get('view');
    const wideOpening = ["campus","plan"].includes(viewer.currentView) &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lightingTimer, parkTimer;
    const surroundings = begin();
    try {
      await Promise.race([preloadDaylight(), new Promise(resolve => { lightingTimer = setTimeout(resolve,90); })]);
      if (!signal.aborted) syncLighting(true);
      if (wideOpening || Object.hasOwn(baseViews, destination)) await surroundings;
      else await Promise.race([surroundings, new Promise(resolve => { parkTimer = setTimeout(resolve,320); })]);
    } finally {
      clearTimeout(lightingTimer);
      clearTimeout(parkTimer);
    }
  }
  function begin() {
    nextFrame = 0;
    if (started || signal.aborted || document.hidden) return;
    started = true;
    return import('./district/runtime.js').then(module => {
      if (!signal.aborted) return module.openPark(three, viewer, signal);
    }).then(async result => {
      if (!result) return;
      if (signal.aborted) { result.dispose(); return; }
      arrivingPark = result;
      try {
        try { await onReady(result.root); }
        catch (error) { if (!signal.aborted) console.warn('周边材质预热失败', error); }
        if (signal.aborted) return;
        park = result;
        viewer.scene.add(park.root);
        redraw();
      } finally {
        if (park !== result) result.dispose();
        arrivingPark = null;
      }
    }).catch(error => { if (!signal.aborted) console.warn('厂区周边场景读取失败', error); });
  }
  function update(time, focused) {
    if (park) return park.sync(time, focused);
    if (!started && !nextFrame && !focused && !document.hidden && !signal.aborted &&
        !window.frameElement?.parentElement?.querySelector('.model-browser-loading')) {
      nextFrame = requestAnimationFrame(begin);
    }
    return false;
  }
  function dispose() {
    abort.abort();
    cancelAnimationFrame(nextFrame);
    arrivingPark?.dispose();
    park?.dispose();
    lighting?.dispose();
    if (pendingImages) releaseImages(pendingImages);
    park = arrivingPark = lighting = pendingImages = null;
  }
  return {get root() { return park?.root ?? arrivingPark?.root; }, preloadDaylight, prepareOpening, syncLighting, update, dispose};
}

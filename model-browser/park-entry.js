import {readLighting, useParkLighting} from './district/lighting.js';

// Load daylight alongside the native campus. The perimeter geometry can then
// join the opening in small batches without changing the lighting mid-frame.
export function createParkEntry(three, viewer, onReady, redraw) {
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
    lighting?.sync(exterior, viewer.currentView);
  }
  async function prepareOpening() {
    // Use the existing loading interval for the perimeter geometry. The timeout
    // preserves the normal background arrival when a visitor has a slow connection.
    let lightingTimer, parkTimer;
    const surroundings = begin();
    try {
      await Promise.race([preloadDaylight(), new Promise(resolve => { lightingTimer = setTimeout(resolve,90); })]);
      if (!signal.aborted) syncLighting(true);
      await Promise.race([surroundings, new Promise(resolve => { parkTimer = setTimeout(resolve,850); })]);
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

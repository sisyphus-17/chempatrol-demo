import {fract, random, skyPixels} from "./plant-sky.js";
import { mix, solarAt, smooth, weatherAt, weatherLabel } from "./plant-weather.js";

import {lightingHost as host, lightingPreview, setLightingPreview} from "./lighting-choice.js";
import {sectionBackdrop} from "./equipment-process.js";
import {lightingPlan} from "./industrial-night-layout.js";
import {createNightFixtures} from "./industrial-night-fixtures.js";
import {createWorkLighting, watchPlacedModels} from "./industrial-work-light.js";
import {canBatchCampusMesh} from "./campus-instances.js";
import {createGrowthPrograms} from "./model-browser/growth-programs.js";

const clear = { cloud: 0, fog: 0, rain: 0, snow: 0, wind: 0, windX: 0 };
// Keep both backgrounds resident. A mode switch only changes the texture reference.
function makeSky(three, renderer, redraw) {
  const slots = { realtime: {}, night: {}, day: {} };
  let worker, nextId = 0, unavailable = false, disposed = false, dirty = false;

  function install(name, pixels, width, height) {
    const slot = slots[name];
    slot.image = {pixels, width, height};
    const source = new three.DataTexture(pixels, width, height, three.RGBAFormat, three.FloatType);
    source.name = "兰州 · 动态天空";
    source.mapping = three.EquirectangularReflectionMapping;
    source.colorSpace = three.LinearSRGBColorSpace;
    source.minFilter = source.magFilter = three.LinearFilter;
    source.needsUpdate = true;

    // Prepare the same cubemap the renderer would otherwise build on first use.
    let target;
    if (three.WebGLCubeRenderTarget && !renderer.getContext().isContextLost()) {
      try {
        target = new three.WebGLCubeRenderTarget(height).fromEquirectangularTexture(renderer, source);
      } catch (error) {
        target?.dispose();
        target = null;
        console.warn("天空贴图预热失败", error);
      }
    }
    const background = target?.texture ?? source;
    background.name = source.name;
    background.userData.skyWidth = width;
    background.userData.skyHorizon = pixels[width * height * 2];
    if (target) source.dispose();
    slot.release?.();
    slot.background = background;
    slot.release = () => (target ?? source).dispose();
    slot.resolve?.();
    slot.resolve = null;
    dirty = true;
    redraw();
  }

  function fallback(name) {
    const slot = slots[name];
    if (!slot.latest || disposed) return;
    const {sun, weather, now} = slot.latest;
    install(name, skyPixels(384, 192, sun, weather, now), 384, 192);
  }

  function stopWorker() {
    worker?.terminate();
    worker = null;
    unavailable = true;
  }

  function update(name, sun, weather, now) {
    if (disposed) return;
    const slot = slots[name];
    slot.latest = {sun, weather, now};
    if (!worker && !unavailable) {
      try {
        worker = new Worker(new URL("./plant-sky.js", import.meta.url), {type: "module"});
        worker.onmessage = ({data}) => {
          if (!disposed && slots[data.mode]?.id === data.id) {
            install(data.mode, data.pixels, data.width, data.height);
          }
        };
        worker.onerror = () => {
          stopWorker();
          for (const key of Object.keys(slots)) fallback(key);
        };
      } catch { stopWorker(); }
    }
    if (!worker) {
      fallback(name);
      return;
    }
    if (!slot.background) {
      // Draw a matching sky while the full-resolution background is generated.
      install(name, skyPixels(64, 32, sun, weather, now), 64, 32);
    }
    slot.ready ??= new Promise(resolve => { slot.resolve = resolve; });
    slot.id = ++nextId;
    worker.postMessage({id: slot.id, mode: name, width: 384, height: 192, sun, weather, now});
  }

  return {
    get(name) { return slots[name].background; },
    update,
    ready() { return Promise.all(Object.values(slots).map(slot => slot.ready)); },
    commit() { const changed = dirty; dirty = false; return changed; },
    restore() {
      // Cube render targets lose their pixels on a graphics reset. Retain
      // the weather worker's original pixels so both modes can be restored.
      for (const [name, slot] of Object.entries(slots)) {
        if (slot.image) {
          const {pixels, width, height} = slot.image;
          install(name, pixels, width, height);
        }
      }
    },
    dispose() {
      disposed = true;
      stopWorker();
      for (const slot of Object.values(slots)) {
        slot.release?.();
        slot.resolve?.();
        slot.background = null;
      }
    }
  };
}

function makePrecipitation(viewport) {
  const layer = document.createElement("canvas");
  layer.className = "plant-precipitation";
  layer.hidden = true;
  layer.setAttribute("aria-hidden", "true");
  const ctx = layer.getContext("2d");
  let lastFrame = 0;
  function render(weather, outdoor, now) {
    const snow = weather.snow > 0;
    const strength = outdoor ? Math.max(weather.snow, weather.rain) : 0;
    if (strength < .03 || !ctx) { if (layer.isConnected) layer.remove(); return; }
    if (!layer.isConnected) viewport.append(layer);
    layer.hidden = false;
    if (now - lastFrame < 33) return;
    lastFrame = now;
    const width = Math.round(viewport.clientWidth / 1.35), height = Math.round(viewport.clientHeight / 1.35);
    if (!width || !height) return;
    if (layer.width !== width || layer.height !== height) { layer.width = width; layer.height = height; }
    ctx.clearRect(0, 0, width, height);
    const seconds = now / 1000;
    const count = Math.round(strength * Math.min(250, width * height / 2800 + 34));
    const drift = weather.windX * (25 + weather.wind * 220) + (snow ? 6 : 25);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const near = random(i + 4, 9);
      const speed = (snow ? 35 : 450) * (.65 + near);
      const x = fract(random(i, 8) + seconds * drift / width + .012 * Math.sin(i + seconds)) * (width + 42) - 21;
      const y = fract(random(i, 18) + seconds * speed / height) * (height + 42) - 21;
      if (snow) {
        const radius = .65 + near * 1.45;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      } else {
        const length = 7 + 15 * near;
        ctx.moveTo(x, y);
        ctx.lineTo(x - drift / speed * length, y - length);
      }
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(190,218,241,.34)";
    ctx.fillStyle = "rgba(230,242,252,.58)";
    if (snow) ctx.fill(); else ctx.stroke();
  }
  return { render, dispose() { layer.remove(); } };
}

export function createPlantAtmosphere({ three, scene, renderer, camera, lighting, viewport, statusAfter, getRoot, requestRender = () => {} }) {
  const { sun, hemisphere } = lighting;
  const sky = makeSky(three, renderer, requestRender);
  const sectionNight = sun.color.clone().setHex(sectionBackdrop.night), sectionDay = sun.color.clone().setHex(sectionBackdrop.day);
  const sectionBackground = sectionNight.clone();
  // Changing the fog class forces every material on the site to be compiled again.
  const fog = new three.Fog(0xc4d4e0, 620, 2800);
  const fixtures = lightingPlan();
  const lamps = createNightFixtures(three, scene, fixtures,renderer.domElement);
  const field = createWorkLighting(three, fixtures, renderer);
  const stopWatching = watchPlacedModels(scene, object => field.install(object, true));
  const precipitation = makePrecipitation(viewport);
  const label = document.createElement("span");
  label.className = "plant-weather-status";
  const statusText=document.createElement("span"), previewButton=document.createElement("button");
  previewButton.type="button";previewButton.className="plant-night-preview";
  label.append(statusText,previewButton);
  statusAfter?.after(label);
  let preview=lightingPreview();
  function pickLighting() {
    if (!realtimeSun) return;
    solar = preview==="day" ? daytimeSun : preview==="night" ? previewSun : realtimeSun;
    if (camera) camera.userData.baseLights = solar.lights;
    const action = preview ? "恢复实时" : realtimeSun.altitude <= -7 ? "预览日景" : "预览夜景";
    if (previewButton.textContent !== action) previewButton.textContent = action;
    if (previewButton.getAttribute("aria-pressed") !== String(!!preview)) {
      previewButton.setAttribute("aria-pressed", String(!!preview));
    }
    const status = weatherLabel(solar, weatherReport);
    if (statusText.textContent !== status.text) statusText.textContent = status.text;
    if (label.title !== status.detail) label.title = status.detail;
  }
  function changePreview() {
    const next = lightingPreview();
    if (next === preview) return;
    preview = next;
    if(preview==="day" && daytimeSun)sky.update("day",daytimeSun,weather,Date.now());
    renderer.shadowMap.needsUpdate=true;
    pickLighting();
    requestRender();
  }
  previewButton.addEventListener("click",event=>{
    event.stopPropagation();
    setLightingPreview(preview ? null : realtimeSun.altitude<=-7 ? "day" : "night");
  });
  host.addEventListener("plant-night-preview-change",changePreview);
  host.addEventListener("popstate",changePreview);
  const originalSunPosition = sun.position.clone(), originalSunColor = sun.color.clone();
  const originalSunTarget = sun.target.position.clone();
  const originalFill = hemisphere.color.clone(), originalGround = hemisphere.groundColor.clone();
  let previousShadowKey, lastShadow = -Infinity, lastSkyMinute, lastPreviewMinute;
  let realtimeSun, previewSun, daytimeSun, solar, weather = clear, visualWeather, weatherReport;
  let lastCheck = -Infinity, skyTick, lastMotion = -1, preparedDistrict;
  const warmTones = new Set();
  let restoreShadowDepth = false;

  function update(now) {
    const motionTick = Math.floor(now / 83);
    const airFrame = !document.hidden && !!solar && solar.lights > .015 && motionTick !== lastMotion;
    lastMotion = motionTick;
    const skyReady = sky.commit();
    if (now - lastCheck < 500 && solar) return skyReady || airFrame;
    lastCheck = now;
    const actual = Date.now();
    weatherReport = weatherAt(actual);
    const tick = Math.floor(actual / 20_000);
    const minute = Math.floor(actual / 60_000);
    const weatherData = weatherReport.data ?? clear;
    const changed = tick !== skyTick || weatherData.at !== visualWeather;
    if (changed) {
      const previousWeather = visualWeather;
      realtimeSun = solarAt(actual);
      const noon=new Date(actual);
      noon.setUTCHours(5,0,0,0);
      daytimeSun={...solarAt(noon.getTime()),label:"日景预览"};
      previewSun = {...realtimeSun, altitude: -26, daylight: 0, direct: 0, lights: 1, evening: true, label: "夜景预览"};
      weather = weatherData;
      const weatherChanged = previousWeather !== weatherData.at;
      if (realtimeSun.altitude > -9 || minute !== lastSkyMinute || weatherChanged) {
        sky.update("realtime", realtimeSun, weather, actual);
        lastSkyMinute = minute;
      }
      if (minute !== lastPreviewMinute || weatherChanged) {
        sky.update("night", previewSun, weather, actual);
        if(preview==="day")sky.update("day",daytimeSun,weather,actual);
        lastPreviewMinute = minute;
      }
      void field.prepare();
      skyTick = tick;
      visualWeather = weatherData.at;
      renderer.shadowMap.needsUpdate = true;
    }
    pickLighting();
    return changed || skyReady || airFrame;
  }

  function installLighting(district, section) {
    field.install(lamps.root);
    field.install(getRoot?.());
    if (section) field.install(section, true);
    if (district !== preparedDistrict) {
      preparedDistrict = district;
      // The exterior terrain receives the same baked lights at the site edge.
      field.install(district?.getObjectByName("Park terrain"));
      field.install(district?.getObjectByName("炼化基地 · 扩展示意"), true);
    }
  }

  // The atlas is shared as immutable CPU data across the two views. Each
  // active renderer uploads its own textures before showing the switch.
  void field.prepare();

  function render(now, { outdoor, ready, district, shadowKey, section, freezeShadows = false }, draw) {
    update(now);
    const { background, backgroundIntensity, environmentIntensity, fog: originalFog } = scene;
    const sunIntensity = sun.intensity, fillIntensity = hemisphere.intensity;
    const exposure = renderer.toneMappingExposure;
    const sunShadow = sun.shadow, shadows = renderer.shadowMap;
    const shadowIntensity = sunShadow.intensity, shadowAuto = sunShadow.autoUpdate;
    const pendingSunShadow = sunShadow.needsUpdate;
    originalSunPosition.copy(sun.position);
    originalSunTarget.copy(sun.target.position);
    originalSunColor.copy(sun.color);
    originalFill.copy(hemisphere.color);
    originalGround.copy(hemisphere.groundColor);

    const { daylight, direct, direction, altitude } = solar;
    // Leave the shadow feature in the program key for both modes. At night
    // the sky's sun contributes no shadows and its depth pass can stay idle.
    const bakedShadows = outdoor && altitude <= -9;
    // The night shader still binds a comparison sampler, even with zero sunlight.
    // Allocate its depth texture on the first draw and after a graphics reset.
    const seedShadowDepth = shadows.enabled && sun.castShadow &&
      (restoreShadowDepth || !sunShadow.map?.depthTexture);
    if (bakedShadows) {
      sunShadow.intensity = 0;
      sunShadow.autoUpdate = false;
      sunShadow.needsUpdate = seedShadowDepth;
    }
    if (seedShadowDepth) sunShadow.needsUpdate = shadows.needsUpdate = true;
    const overcast = Math.max(weather.cloud * .62, weather.rain * .78, weather.snow * .72, weather.fog * .45);
    scene.background = section ? sectionBackground.lerpColors(sectionNight, sectionDay, daylight)
      : sky.get(preview ?? "realtime") ?? background;
    scene.backgroundIntensity = 1;
    scene.environmentIntensity *= mix(outdoor ? .095 : .34, 1 - overcast * .06, daylight);
    const dim = 1 - daylight;
    const altitudeScale = outdoor && camera ? Math.max(0, camera.position.y - 430) : 0;
    if (outdoor) renderer.toneMappingExposure = exposure * mix(1 + overcast * .045 * daylight, 1.23, solar.lights);
    if (outdoor && daylight > .35) {
      // Keep the entire core plant inside the linear fog start distance so daytime views stay crisp and haze-free,
      // while the industrial skyline blends gradually into the far mountains.
      const hazeAmount = Math.max(weather.fog, weather.rain * .55, weather.snow * .65);
      // The end ridges are 7–9 km from the valley centre. In clear weather
      // leave their shading visible even through the longest lenses.
      const clearValley = 1 - smooth(0, .3, hazeAmount);
      fog.color.setRGB(
        mix(.62, .76, daylight) - overcast * .03 - .46 * clearValley,
        mix(.72, .84, daylight) - overcast * .02 - .41 * clearValley,
        mix(.82, .91, daylight) - overcast * .01 - .33 * clearValley
      );
      fog.near = mix(720, 560, hazeAmount) + altitudeScale * 1.9;
      fog.far = mix(5060, 2850, hazeAmount) + altitudeScale * 3 + 5800 * clearValley;
    } else {
      if (solar.evening) fog.color.setRGB(.011, .032, .078);
      else fog.color.setRGB(mix(.006, .54, daylight), mix(.021, .65, daylight), mix(.045, .77, daylight));
      const density = outdoor ? Math.min(.00105, mix(.00054,.00032,daylight) + weather.fog * .00045 + weather.rain * .00035 + weather.snow * .00050) : .00019;
      // Match the half-opacity distance of exponential haze at ground level.
      fog.near = 0;
      fog.far = (2 * Math.sqrt(Math.LN2) / density) * (1 + altitudeScale / 235);
    }
    scene.fog = fog;
    const nightRelief = outdoor ? (1 - smooth(-10, -2, altitude)) * (1 - overcast * .65) : 0;
    sun.intensity *= mix(outdoor ? .012 + .012 * nightRelief : .025, 1 - overcast * .28, direct);
    const reach = Math.max(570, originalSunPosition.distanceTo(sun.target.position));
    // The original shadow camera covers a single part of the site. Move it in
    // whole blocks to keep the same texel density outside the dual-line plant.
    const focus = outdoor && !bakedShadows && district?.userData.shadowFocus;
    const localShadow = focus && (Math.abs(focus.x)>264 || Math.abs(focus.z)>203);
    if (localShadow) {
      sun.target.position.set(Math.round(focus.x/80)*80, 12, Math.round(focus.z/80)*80);
      sun.target.updateMatrixWorld();
    }
    sun.position.copy(sun.target.position);
    if (altitude >= -2) {
      sun.position.x += direction[0] * reach;
      sun.position.y += Math.max(.025, direction[1]) * reach;
      sun.position.z += direction[2] * reach;
    } else {
      sun.position.x -= 230;
      sun.position.y += 500;
      sun.position.z -= 225;
    }
    const warm = 1 - smooth(6, 30, altitude);
    sun.color.setRGB(1, mix(.98, mix(.94, .60, warm), daylight), mix(.95, mix(.86, .38, warm), daylight));
    if (nightRelief > 0) sun.color.setRGB(.96, .97, .95);
    hemisphere.color.setRGB(mix(.40, .76, daylight), mix(.51, .86, daylight), mix(.58, 1, daylight));
    hemisphere.groundColor.setRGB(mix(.19, .50, daylight), mix(.18, .44, daylight), mix(.165, .37, daylight));
    hemisphere.intensity = fillIntensity * mix(outdoor ? .145 : .78, 1 - overcast * .06, daylight) + dim * (outdoor ? .006 : .06);
    if (section) {
      // Keep the cut face readable while the user rotates the isolated equipment.
      sun.position.set(-.53, .83, .67).normalize().applyQuaternion(camera.quaternion)
        .multiplyScalar(reach).add(sun.target.position);
      sun.color.setRGB(1, .97, .91);
      sun.intensity = 2.3;
      sunShadow.intensity = 0;
      hemisphere.color.setRGB(.8, .91, 1);
      hemisphere.groundColor.setRGB(.41, .49, .57);
      hemisphere.intensity = 1.58;
      scene.environmentIntensity = 1.06;
      renderer.toneMappingExposure = 1.22;
    }
    installLighting(district, section);
    const overview = camera && outdoor ? smooth(180, 1200, camera.position.y) : 0;
    field.setAmount(outdoor && !section && ready ? solar.lights * (1-.59*overview) : 0);
    const visibleWeather = outdoor && !section;
    lamps.sync(now, solar.lights, weather, ready, visibleWeather,district?.userData.vents);
    precipitation.render(weather, visibleWeather, now);
    const automatic = shadows.autoUpdate;
    if (freezeShadows) {
      shadows.autoUpdate = false;
    } else if (shadowKey != null) {
      shadows.autoUpdate = false;
      const interval = outdoor ? mix(1050, 300, solar.daylight) : 180;
      if (previousShadowKey !== shadowKey || sun.shadow.needsUpdate || now - lastShadow >= interval) shadows.needsUpdate = true;
      if (shadows.needsUpdate && !bakedShadows) lastShadow = now;
    } else if (previousShadowKey != null) shadows.needsUpdate = true;
    previousShadowKey = freezeShadows ? previousShadowKey : shadowKey;
    try {
      if (ready && outdoor && camera && !warmTones.has(renderer.toneMapping)) {
        warmTones.add(renderer.toneMapping);
        renderer.compileAsync(lamps.root, camera, scene).catch(error => console.warn("夜景灯具预热失败", error));
      }
      const rendered = draw();
      if (seedShadowDepth && sunShadow.map?.depthTexture && !sunShadow.needsUpdate) restoreShadowDepth = false;
      return rendered;
    }
    finally {
      shadows.autoUpdate = automatic;
      scene.background = background;
      scene.backgroundIntensity = backgroundIntensity;
      scene.environmentIntensity = environmentIntensity;
      scene.fog = originalFog;
      sun.position.copy(originalSunPosition);
      if (localShadow) {
        sun.target.position.copy(originalSunTarget);
        sun.target.updateMatrixWorld();
      }
      sun.color.copy(originalSunColor);
      sun.intensity = sunIntensity;
      sunShadow.intensity = shadowIntensity;
      sunShadow.autoUpdate = shadowAuto;
      if (bakedShadows) sunShadow.needsUpdate = pendingSunShadow;
      renderer.toneMappingExposure = exposure;
      hemisphere.color.copy(originalFill);
      hemisphere.groundColor.copy(originalGround);
      hemisphere.intensity = fillIntensity;
    }
  }

  function dispose() { host.removeEventListener("plant-night-preview-change",changePreview);host.removeEventListener("popstate",changePreview);stopWatching(); field.dispose(); lamps.dispose(); precipitation.dispose(); sky.dispose(); label.remove(); }
  function prepareOpening() {
    update(performance.now());
    return Promise.all([field.prepare(), sky.ready()]);
  }
  async function warmPrograms(options) {
    if (!camera || renderer.getContext().isContextLost()) return;
    // Prepare the actual material/vertex layouts in small submissions while
    // the original loading panel is active. The driver can link them in parallel.
    const withLighting = action => render(performance.now(), options, action);
    const programs = createGrowthPrograms(three, renderer, scene, camera, null, withLighting);
    try {
      installLighting(options.district, options.section);
      scene.traverse(mesh => {
        if (!mesh.isMesh) return;
        programs.add(mesh, null);
        // The first low pass over the core plant also uses instanced pump and roof materials.
        if (options.outdoor && canBatchCampusMesh(mesh, field.canInstance)) {
          programs.add(new three.InstancedMesh(mesh.geometry, mesh.material, 0), null);
        }
      });
      await programs.prepareOpening(true, false);
    } catch (error) {
      console.warn("厂区昼夜材质预热失败", error);
    } finally { programs.dispose(); }
  }

  function restoreGraphics() {
    sky.restore();
    warmTones.clear();
    restoreShadowDepth = true;
    lastShadow = -Infinity;
    requestRender();
  }
  return { update, render, prepareOpening, warmPrograms, restoreGraphics, canInstance: field.canInstance,
    drawPrecipitation(now, outdoor) { precipitation.render(weather, outdoor, now); }, dispose };

}


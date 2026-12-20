import {createGrowthControls} from "./growth-controls.js";
import {createAssemblyEffects} from "./growth-effects.js";
import {createGrowthPrograms} from "./growth-programs.js";
import {baseViews} from "./district/base-layout.js";

// The cut advances in world metres. A draw borrows materials only for its own
// duration, so picking, sectioning and the live simulation always see the real model.
const phases = {
  ground:    { start: 0,   end: .25, sweep: true },
  frame:     { start: .09, end: .51 },
  equipment: { start: .21, end: .74 },
  roof:      { start: .49, end: .75, sweep: true },
  pipes:     { start: .50, end: .87, sweep: true },
  details:   { start: .62, end: .89 },
  fittings:  { start: .75, end: .91 },
  focus:     { start: .03, end: .86 },
  refinery:  { start: .08, end: .91 },
  parkRoad:     { start: 0,   end: .36, sweep: true },
  parkBuildings:{ start: .16, end: .68 },
  parkPlanting: { start: .43, end: .83 },
  parkTraffic:  { start: .79, end: .91 }
};

function layerPhase(mesh) {
  const {layer = "", equipment_tag: tag} = mesh.userData;
  const name = mesh.name + " " + (mesh.parent?.name || "");
  const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name || "";
  // The survey bed provides a fixed reference while the road network is laid out.
  if (/Far_background_ground|Site_500x360m/i.test(name)) return null;
  if (/nameplate/i.test(name) || /roof_detail|roof_fittings|robot_switch/.test(layer)) return "fittings";
  if (/paving|markings|apron|ground_detail|robot_access/.test(layer) ||
      /Roads_nonoverlapping|containment/i.test(name) || /concrete plinth|epoxy floor/i.test(material)) return "ground";
  if (layer === "main_pipe_rack") return /structural steel/i.test(material) ? "frame" : "pipes";
  if (/landscape|forecourt_(vehicle|scale|furniture)|robot_(motion|equipment)|field_instrument/.test(layer)) return "details";
  if (mesh.userData.isRoof || mesh.userData.roof === true || /conveyor_canopy|^roof$/.test(layer)) return "roof";
  if (/piping|pipework|cable_tray|conveyor_belt|field_valve|robot_rail/.test(layer)) return "pipes";
  if (layer === "power_cable_bridge") return /post|support/i.test(name) ? "frame" : "pipes";
  if (/structure|support|wall|fence|shelter/.test(layer) || /Perimeter_fence|gantry/i.test(name)) return "frame";
  if (tag || /equipment|interior|tank_farm|cooling/.test(layer)) return "equipment";
  return "details";
}

// Keep the cut plane, uniforms and GPU programs together across overview replays.
export function createGrowthMaterialCache(three) {
  const entries = new Map();
  return {
    forGroup(id) {
      if (!entries.has(id)) entries.set(id, {
        plane: new three.Plane(), band: {value: .08}, materials: new Map()
      });
      return entries.get(id);
    },
    dispose() {
      for (const {materials} of entries.values()) for (const {copy} of materials.values()) copy.dispose();
      entries.clear();
    }
  };
}

const growthSources = new WeakMap();
function growthSource(material) { return growthSources.get(material); }

function clippedMaterial(material, group) {
  const entry = group.materials.get(material);
  if (entry) {
    const copy = entry.copy;
    if (entry.hook !== material.onBeforeCompile || copy.envMap !== material.envMap) {
      entry.hook = material.onBeforeCompile;
      copy.envMap = material.envMap;
      copy.envMapIntensity = material.envMapIntensity;
      copy.needsUpdate = true;
    }
    return copy;
  }
  const temporary = material.clone();
  growthSources.set(temporary, material);
  temporary.clippingPlanes = [...(material.clippingPlanes || []), group.plane];
  temporary.clipShadows = false;
  // Production belts and aeration surfaces install their own shader callbacks.
  temporary.customProgramCacheKey = () => material.customProgramCacheKey() + "/growth-edge";
  const {band, phase} = group;
  temporary.onBeforeCompile = function(shader, renderer) {
    material.onBeforeCompile.call(this, shader, renderer);
    const output = "#include <opaque_fragment>";
    if (!shader.fragmentShader.includes(output)) return;
    shader.uniforms.uGrowthBand = band;
    shader.uniforms.uGrowthStrength = {value: phase === "details" ? .12 : phase === "fittings" ? .36 : 1};
    shader.fragmentShader = "uniform float uGrowthBand, uGrowthStrength;\n" + shader.fragmentShader.replace(output, `
      #if NUM_CLIPPING_PLANES > 0
      {
        vec4 growthPlane = clippingPlanes[NUM_CLIPPING_PLANES - 1];
        float inward = growthPlane.w - dot(vClipPosition, growthPlane.xyz);
        float band = max(uGrowthBand, min(fwidth(inward), uGrowthBand * 1.8));
        float seam = 1.0 - smoothstep(0.0, band, inward);
        float halo = 1.0 - smoothstep(0.0, 2.5 * band, inward);
        // A lid parallel to the cutting plane must not flash across its whole face.
        float crossesFace = smoothstep(.02 * band, .32 * band, fwidth(inward));
        outgoingLight = mix(outgoingLight, vec3(.48, 2.2, 1.70), crossesFace * uGrowthStrength * (.82 * seam + .15 * halo));
      }
      #endif
      #include <opaque_fragment>`);
  };
  group.materials.set(material, {copy:temporary, hook:material.onBeforeCompile});
  return temporary;
}

function surveySurface(three, root, metadata) {
  let bed;
  root.getObjectByName("Site_500x360m")?.traverse(mesh => {
    if (/mineral gravel/i.test(mesh.material?.name || "")) bed = mesh.userData.physicsBox;
  });
  if (!bed?.isBox3) return null;
  const size = bed.getSize(new three.Vector3()), center = bed.getCenter(new three.Vector3());
  const gate = metadata.buildings?.find(building => building.id === "Main_gatehouse")?.center;
  const origin = gate ? new three.Vector2((gate[0]-bed.min.x)/size.x, (bed.max.z+gate[1])/size.z) : new three.Vector2(.5,0);
  const radius = Math.hypot(Math.max(origin.x,1-origin.x)*size.x,Math.max(origin.y,1-origin.y)*size.z);
  const material = new three.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
    uniforms: {uTime: {value: 0}, uSize: {value: new three.Vector2(size.x, size.z)}, uOrigin:{value:origin}, uRadius:{value:radius}},
    vertexShader: `varying vec2 siteUV;
      void main(){siteUV=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 siteUV; uniform vec2 uSize,uOrigin; uniform float uTime,uRadius;
      float gridLine(vec2 grid){
        vec2 d=abs(fract(grid-.5)-.5)/max(fwidth(grid),vec2(.0001));return 1.-min(1.,min(d.x,d.y));
      }
      void main(){
        vec2 metres=(siteUV-.5)*uSize;
        float grid=gridLine(metres/10.),major=gridLine(metres/50.);
        float front=(.016+smoothstep(0.,.41,uTime))*uRadius-length((siteUV-uOrigin)*uSize);
        float core=1.-smoothstep(.4,2.,abs(front));
        float echo=.38*(1.-smoothstep(.4,1.7,abs(front-6.5)));
        float wake=smoothstep(-1.,2.,front)*(1.-smoothstep(0.,26.,front));
        vec2 edge=min(siteUV,1.-siteUV)*uSize;
        float fence=1.-smoothstep(.45,1.45,min(edge.x,edge.y));
        float fade=1.-smoothstep(.31,.51,uTime);
        float line=max(grid*.26,major*.46)+fence*.47;
        float alpha=clamp(line*(.57+.43*smoothstep(-1.,3.,front))+core*.92+echo+wake*.12,0.,.94)*fade;
        gl_FragColor=vec4(mix(vec3(.08,.53,.54),vec3(.62,1.,.9),max(core,echo)),alpha);
        #include <colorspace_fragment>
      }`
  });
  const plane = new three.Mesh(new three.PlaneGeometry(size.x, size.z), material);
  plane.name = "Construction_survey_grid";
  plane.raycast = () => {};
  plane.rotation.x = -Math.PI/2;
  plane.position.set(center.x, bed.max.y + .012, center.z);
  return plane;
}

export function createModelGrowth({three, scene, renderer, camera, root, production, district, equipment, view, metadata, panel, manual, onFinish, surveyRoot, materialCache, withLighting = run => run()}) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches && !manual) return null;

  const cache = materialCache || createGrowthMaterialCache(three);
  const groups = new Map(), memberships = new WeakMap(), overlays = [];
  const programs = createGrowthPrograms(three, renderer, scene, camera, clippedMaterial, withLighting);
  const site = new three.Box3(), scratch = new three.Box3();
  const section = scene.getObjectByName("Device_section_illustration");
  const overview = !equipment && view === "campus";
  const wide = !equipment && (overview || view === "plan" || Object.hasOwn(baseViews, view));
  const duration = wide ? 7800 : equipment || view === "productiontransport" ? 3600 : 4800;
  const paving = new three.Box3(), structures = new three.Box3();
  function include(mesh, phase, scope, bounds, withinSite = true, moves = false) {
    if (!mesh.material || !mesh.geometry) return;
    if (!phase) return programs.add(mesh, null, 0);
    if (!bounds?.isBox3) {
      const source = mesh.isInstancedMesh ? mesh : mesh.geometry;
      if (!source.boundingBox) source.computeBoundingBox();
      bounds = scratch.copy(source.boundingBox).applyMatrix4(mesh.matrixWorld);
    }
    if (bounds.isEmpty() || !Number.isFinite(bounds.min.y + bounds.max.y)) return;
    if (wide && phase === "parkRoad" && bounds.max.y > 1) phase = "parkBuildings";
    const shared = wide && phase !== "parkTraffic" && phase !== "focus";
    const timing = shared ? (phase === "ground" || phase === "parkRoad" ? phases.ground : phases.refinery) : phases[phase];
    const extent = shared ? (timing.sweep ? paving : structures) : null;
    extent?.union(bounds);
    programs.add(mesh, null, timing.start);
    const id = phase + "/" + scope;
    let group = groups.get(id);
    if (!group) {
      group = {phase, timing, extent, bounds: new three.Box3(), meshes: [], limits: [], clippedCache: new WeakMap(), ...cache.forGroup(id)};
      groups.set(id, group);
    }
    group.bounds.union(bounds);
    group.meshes.push(mesh);
    // Retain projected distances, never the shared temporary bounding box.
    const axis = timing.sweep ? sweepAxis : vertical;
    const {min, max} = bounds;
    group.limits.push(moves ? -Infinity : axis.x*min.x + axis.y*min.y + axis.z*max.z,
                      moves ?  Infinity : axis.x*max.x + axis.y*max.y + axis.z*min.z);
    memberships.set(mesh, group);
    programs.add(mesh, group, timing.start);
    if (withinSite) site.union(bounds);
  }

  const sweepAxis = new three.Vector3(.34,.035,-.94).normalize(), vertical = new three.Vector3(0,1,0);
  scene.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const bounds = mesh.userData.physicsBox;
    if (equipment?.inspectionSet?.has(mesh)) return include(mesh, "focus", "selected", bounds);
    const {building_id, zone, layer} = mesh.userData;
    const scope = layer === "main_pipe_rack" ? mesh.parent.name : building_id || zone || "site";
    include(mesh, layerPhase(mesh), scope, bounds);
  });
  // Generated section parts share the vessel's cutting front. Moving vehicles
  // still run on their usual clocks and appear on the completed roads.
  section?.traverse(mesh => { if (mesh.isMesh) include(mesh, "focus", "selected", null, true, true); });
  for (const part of production.children) {
    const focus = view === "productiontransport" && part.name === "Production_Loading_vehicle_1";
    part.traverse(mesh => { if (mesh.isMesh) include(mesh, focus ? "focus" : "details", part.name, null, true, true); });
  }
  for (const child of scene.children) {
    if (child === root || child === section || child === production || child === district || child === surveyRoot) continue;
    const lighting = child.name === "厂区夜间照明";
    let lampBatch = 0;
    child.traverse(item => {
      if (!item.isMesh && !item.isLine && !item.isSprite && !item.isPoints) return;
      // Install mounts, lenses and air effects across the final assembly passes.
      const reveal = lighting ? Math.min(.92, .805 + lampBatch++ * .0029) : .93;
      overlays.push({item, reveal});
      // The perimeter uses the same instanced fixtures as the campus when it arrives.
      programs.add(item, null, lighting ? 0 : .93);
    });
  }
  if (!groups.size) return null;

  const size = site.getSize(new three.Vector3()), center = new three.Vector3();
  function configure(group) {
    const {start, end, sweep} = group.timing;
    const axis = (sweep ? sweepAxis : vertical).clone();
    // A shared percentage alone advances faster through taller meshes. Use the
    // same world-space limits on both sides of the original campus boundary.
    const extent = group.extent || group.bounds;
    extent.getCenter(center);
    group.center = group.bounds.getCenter(new three.Vector3());
    const half = extent.getSize(new three.Vector3()).multiplyScalar(.5);
    const radius = Math.abs(axis.x)*half.x + Math.abs(axis.y)*half.y + Math.abs(axis.z)*half.z;
    const middle = axis.dot(center);
    group.low = middle - radius - .025;
    group.high = middle + radius + .025;
    group.plane.set(axis.negate(), group.low);
    const clamp = n => Math.max(0, Math.min(1, n));
    const east = clamp((center.x - site.min.x) / (size.x || 1)), north = clamp((site.max.z - center.z) / (size.z || 1));
    const stagger = group.extent || group.phase === "focus" ? 0 : .085 * (.30*east + .70*north);
    group.start = start + stagger;
    group.end = end + stagger;
  }
  for (const group of groups.values()) configure(group);

  // The perimeter is requested after the first usable frame. It joins the running
  // build at its current time, including when the user has paused or replayed it.
  let registered = null, running = false;
  function addDistrict(park) {
    if (!park || registered === park) return;
    registered = park;
    park.updateWorldMatrix(true, true);
    function visit(node, phase, scope, moves = false) {
      if (node.userData.buildPhase) {
        phase = node.userData.buildPhase;
        if (!node.isMesh) scope = 'park/' + (node.name || node.id);
      }
      moves ||= phase === 'parkTraffic' || node.name.startsWith('装卸卷门');
      if (phase !== 'base' && node.isMesh) include(node, phase, scope, null, false, moves);
      else if (node.isMesh) programs.add(node, null, -1);
      for (const child of node.children) visit(child, phase, scope, moves);
    }
    visit(park, 'parkRoad', 'park/roads');
    for (const group of groups.values()) if (group.extent || group.start === undefined) configure(group);
    if (running) return programs.prepareArrival(drawn + .05);
  }
  addDistrict(district);

  const hidden = [], changed = [], originals = [];
  let finished = false, paused = false, dirty = true, previousTime = null, elapsed = 0, drawn = 0;
  const survey = !equipment && ["campus","plan"].includes(view) ? surveySurface(three, root, metadata) : null;
  if (survey) scene.add(survey);
  const effects = overview ? createAssemblyEffects(three,scene,root,groups,metadata.connections || [],renderer.domElement) : null;
  if (survey) programs.add(survey);
  scene.getObjectByName('Construction_blueprint')?.traverse(object => programs.add(object));
  let preparedEnvironment = scene.environment;
  let openingReady = false;
  const savedPixelRatio = renderer.getPixelRatio();
  let growthPixelRatioActive = false;
  let shadowStage = 0;
  function setGrowthPixelRatio(active) {
    if (active === growthPixelRatioActive) return;
    growthPixelRatioActive = active;
    if (active && savedPixelRatio > 1.25) renderer.setPixelRatio(1.25);
    else if (!active && renderer.getPixelRatio() !== savedPixelRatio) renderer.setPixelRatio(savedPixelRatio);
  }
  const firstOverview = overview && !manual && !!window.frameElement?.parentElement?.querySelector(".model-browser-loading");
  const ready = Promise.resolve(programs.prepareOpening(firstOverview)).catch(error => {
    console.warn("构建材质预热失败", error);
  }).then(() => { openingReady = true; dirty = true; });
  running = true;
  const controls = createGrowthControls({canvas: renderer.domElement, motion, toggle, finish, panel});
  function toggle() {
    paused = !paused;
    previousTime = null;
    dirty = true;
    controls.update(paused);
  }
  function resumeClock() { previousTime = null; }
  document.addEventListener('visibilitychange', resumeClock);
  function finish() {
    if (finished) return;
    finished = true;
    setGrowthPixelRatio(false);
    document.removeEventListener('visibilitychange', resumeClock);
    controls.dispose();
    programs.dispose();
    effects?.dispose();
    if (survey) { scene.remove(survey); survey.geometry.dispose(); survey.material.dispose(); }
    if (!materialCache) cache.dispose();
    groups.clear();
    onFinish();
  }

  // Hold the first frame behind the platform's existing loading panel. Cached
  // and standalone opens follow the same sequence from the first visible draw.
  function progress(now) {
    if (paused) return elapsed / duration;
    if (previousTime === null) {
      if (document.hidden || window.frameElement?.parentElement?.querySelector(".model-browser-loading")) return elapsed / duration;
      previousTime = now;
    }
    // Clamp per-frame delta so brief browser GC or tab switches never jump across build phases.
    elapsed += Math.min(50, Math.max(0, now - previousTime));
    previousTime = now;
    return Math.min(1, elapsed / duration);
  }
  function conceal(object) {
    if (object.visible) { hidden.push(object); object.visible = false; }
  }
  function getClipped(mesh, original, group) {
    let swapped = group.clippedCache.get(mesh);
    if (!swapped) {
      swapped = Array.isArray(original) ? original.map(m => clippedMaterial(m, group)) : clippedMaterial(original, group);
      group.clippedCache.set(mesh, swapped);
    }
    return swapped;
  }
  function render(now, draw = () => renderer.render(scene, camera)) {
    if (!openingReady) return;
    if (scene.environment !== preparedEnvironment && drawn < .02) {
      preparedEnvironment = scene.environment;
      programs.refresh();
    }
    const t = progress(now);
    programs.step(t);
    if ((!paused && t >= 1) || (!panel && document.body.dataset.navigationMode === "true")) {
      finish();
      draw();
      return;
    }
    setGrowthPixelRatio(true);
    drawn = t;
    dirty = false;
    if (survey) {
      survey.visible = t < .52;
      survey.material.uniforms.uTime.value = t;
    }
    const pixelScale = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, renderer.domElement.clientHeight);
    const shadows = renderer.shadowMap, autoShadow = shadows.autoUpdate;
    const lights = registered?.userData.buildLighting, night = lights?.strength.value;
    try {
      if (lights) {
        lights.strength.value = night * three.MathUtils.smoothstep(t, .29, .49);
        lights.scatter.value = night * three.MathUtils.smoothstep(t, .75, .94);
      }
      for (const group of groups.values()) {
        if (t >= group.end) continue;
        if (t <= group.start) { for (const mesh of group.meshes) conceal(mesh); continue; }
        const part = (t - group.start) / (group.end - group.start);
        const eased = part*part*(3 - 2*part);
        // Most of the refinery is below the first third of its tallest stack.
        // Keep the same cut through the decks, instanced vessels and lamp cores.
        const height = group.timing === phases.refinery ? eased*eased : eased;
        group.plane.constant = group.low + (group.high - group.low)*height;
        group.band.value = Math.max(.012, Math.min(1.65, (group.high - group.low)*.07,
          group.center.distanceTo(camera.position)*pixelScale*1.9));
        const front = group.plane.constant, behindGlow = front - 3 * group.band.value;
        for (let i=0; i<group.meshes.length; i++) {
          const mesh = group.meshes[i];
          if (!mesh.visible) continue;
          if (group.limits[2*i] > front + .002) { conceal(mesh); continue; }
          if (group.limits[2*i+1] < behindGlow) continue;
          const original = mesh.material;
          changed.push(mesh);
          originals.push(original);
          mesh.material = getClipped(mesh, original, group);
        }
      }
      effects?.update(t);
      if (t < .93) for (const {item, reveal} of overlays) if (t < reveal) conceal(item);
      // Avoid expensive per-frame shadow-map rebuilds during the growth sweep; refresh once mid-build and onFinish.
      shadows.autoUpdate = false;
      const nextStage = t >= .55 ? 1 : 0;
      if (nextStage > shadowStage) {
        shadowStage = nextStage;
        shadows.needsUpdate = true;
      }
      draw();
    } finally {
      if (lights) lights.strength.value = lights.scatter.value = night;
      shadows.autoUpdate = autoShadow;
      for (let i = 0; i < changed.length; i++) changed[i].material = originals[i];
      for (const mesh of hidden) mesh.visible = true;
      originals.length = changed.length = hidden.length = 0;
    }
  }
  function allowsHit(hit) {
    const group = memberships.get(hit.object);
    return !group || drawn >= group.end ||
      (drawn > group.start && group.plane.distanceToPoint(hit.point) >= -.001);
  }
  return {ready, render, finish, growthSource, allowsHit, addDistrict, get needsFrame() { return dirty || !paused; }};
}

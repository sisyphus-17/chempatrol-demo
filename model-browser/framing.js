// Resolve physical ownership once. A line valve may carry the same picking tag as a vessel.
export function inspectionGeometry(tag, meshes, combined, layoutBounds) {
  const owned = meshes.filter(mesh => {
    for (let node = mesh; node; node = node.parent) {
      if (node.name === tag || node.userData?.name === tag) return true;
    }
    return false;
  });
  const inspectionMeshes = owned.length ? owned : meshes;
  const inspectionBounds = combined.clone().makeEmpty();
  for (const mesh of inspectionMeshes) inspectionBounds.union(mesh.userData.physicsBox);
  return { inspectionMeshes, inspectionSet: new Set(inspectionMeshes), inspectionBounds,
    frame: layoutBounds || inspectionBounds };
}

export function inspectionContext(entry, views) {
  const unitView = {SOAP: "unit", BD01: "butadiene", STORAGE: "tanks"}[entry.layout?.unit];
  if (unitView && views[unitView]) return unitView;
  const mesh = entry.inspectionMeshes.find(mesh => mesh.userData.building_id);
  if (!mesh) return "campus";
  const {building_id: building, floor_index: floor} = mesh.userData;
  if (building === "Rosin_handling_building" && views.unit) return "unit";
  const candidates = Object.entries(views).filter(([key, view]) => !key.startsWith("robot") && view.building === building);
  return (candidates.find(([, view]) => floor != null && view.floor === floor)
    || candidates.find(([, view]) => view.floor == null) || candidates[0])?.[0] || "campus";
}

export function rememberInspectionView(api, {transitioning, roof, walls, isolate}) {
  const key = api.currentView;
  if (transitioning || api.walking || api.robots?.planning || document.body.dataset.browseMode === "patrol")
    return () => api.setView(key);
  const position = api.camera.position.clone(), target = api.controls.target.clone(), fov = api.camera.fov;
  return () => {
    api.setView(key, true);
    api.controls.dispatchEvent({type: "start"});
    api.camera.position.copy(position);
    api.controls.target.copy(target);
    api.camera.fov = fov;
    api.camera.updateProjectionMatrix();
    api.setRoof(roof);
    api.setWalls(walls);
    api.setIsolation(isolate);
    api.controls.update();
    api.renderNow();
  };
}

function visibleRect(selector) {
  const rect = document.querySelector(selector)?.getBoundingClientRect();
  return rect?.width && rect.height ? rect : null;
}

export function browsingArea() {
  const width = innerWidth, height = innerHeight;
  const gap = 18;
  const left = (visibleRect("#browser-sidebar")?.right || 0) + gap;
  const right = (visibleRect("#selection")?.left || width) - gap;
  const modebarBottom = visibleRect("#browser-modebar")?.bottom || 0;
  const maniBottom = visibleRect("#browser-mani")?.bottom || 0;
  // Leave clear breathing room below the top toolbar (and account for compact top pills).
  const top = Math.max(modebarBottom + gap, maniBottom > modebarBottom ? modebarBottom + Math.min(34, (maniBottom - modebarBottom) * .55) + 8 : 0);
  const bottomCandidates = [height - gap];
  if (document.body.classList.contains("viewer-workspace")) {
    bottomCandidates.push(height - 58);
  }
  for (const sel of [".plant-weather-status", "#standalone-back", ".ai-map-dock", ".ai-map-bar"]) {
    const r = visibleRect(sel);
    if (r && r.top > height * .72) bottomCandidates.push(r.top - 12);
  }
  const bottom = Math.max(top + 120, Math.min(...bottomCandidates));
  return {left, top, width: Math.max(120, right - left), height: Math.max(120, bottom - top)};
}

// Project the eight corners onto the camera's own axes, including their relative depth.
export function fittedDistance(camera, box, direction, center, fov, fill) {
  const area = browsingArea();
  const right = camera.up.clone().cross(direction).normalize();
  const up = direction.clone().cross(right);
  const corner = center.clone();
  const slopeY = Math.tan(fov * Math.PI / 360);
  const fitX = slopeY * camera.aspect * (area.width / innerWidth) * fill;
  const fitY = slopeY * (area.height / innerHeight) * fill;
  let distance = 0;
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z).sub(center);
        distance = Math.max(distance, corner.dot(direction) +
          Math.max(Math.abs(corner.dot(right)) / fitX, Math.abs(corner.dot(up)) / fitY));
      }
    }
  }
  return Math.max(distance, 0.35);
}

export function campusPose(camera, preset, metadata, view) {
  const target = camera.position.clone().set(0, 0, 0);
  const direction = target.clone().fromArray(preset.pos).sub(target.clone().fromArray(preset.at)).normalize();
  const area = browsingArea();
  const overview = view === "campus";
  if (overview) {
    // Balanced 3/4 aerial angle over the main gate so all towers, tanks, and workshops stay unobstructed.
    const yaw = 16 * Math.PI / 180;
    const pitch = 37 * Math.PI / 180;
    direction.set(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
  }
  const right = camera.up.clone().cross(direction).normalize(), up = direction.clone().cross(right);
  const slope = Math.tan((preset.fov || 43) * Math.PI / 360);
  const fill = overview ? .91 : .89;
  const slopeX = slope * camera.aspect * area.width / innerWidth * fill;
  const slopeY = slope * area.height / innerHeight * fill;
  let left = Infinity, bottom = Infinity, top = -Infinity, rightEdge = -Infinity;
  const point = target.clone();
  function includeFootprint(cx, cz, width, depth, elevation) {
    for (const x of [cx - width / 2, cx + width / 2]) {
      for (const z of [cz - depth / 2, cz + depth / 2]) {
        point.set(x, elevation, z);
        const h = point.dot(right), v = point.dot(up), d = point.dot(direction);
        left = Math.min(left, h - slopeX * d);
        rightEdge = Math.max(rightEdge, h + slopeX * d);
        bottom = Math.min(bottom, v - slopeY * d);
        top = Math.max(top, v + slopeY * d);
      }
    }
  }
  includeFootprint(0, 0, ...metadata.site_dimensions_m, 0);
  for (const {center, size, top_m} of metadata.equipment_layout || [])
    includeFootprint(center[0], -center[1], size[0], size[1], top_m);
  for (const {center, size} of metadata.buildings || [])
    includeFootprint(center[0], -center[1], size[0], size[1], size[2]);
  // Translate the orbit target in the image plane so the near fence and rear towers share the available frame.
  target.addScaledVector(right, (rightEdge + left) / 2).addScaledVector(up, (top + bottom) / 2);
  const distance = Math.max((rightEdge - left) / (2 * slopeX), (top - bottom) / (2 * slopeY));
  return {to: target.clone().addScaledVector(direction, distance), target};
}

let activeArea = null;

// Keep the identifier attached to the selected piece of equipment as the operator orbits or zooms.
export function createEquipmentLabel(camera) {
  const label = document.createElement("div");
  label.className = "workspace-equipment-label";
  label.setAttribute("aria-hidden", "true");
  label.hidden = true;
  document.body.append(label);
  const world = camera.position.clone(), screen = world.clone();
  let tag = "", halfWidth = 0, lastX = NaN, lastY = NaN;
  function select(entry, stage) {
    tag = entry && stage < 3 ? entry.tag : "";
    label.hidden = true;
    if (!tag) return;
    label.textContent = tag;
    entry.inspectionBounds.getCenter(world);
    world.y = entry.inspectionBounds.max.y;
    halfWidth = 0;
    lastX = lastY = NaN;
  }
  function update() {
    if (!tag || !activeArea) { if (!label.hidden) label.hidden = true; return; }
    screen.copy(world).project(camera);
    const x = Math.round((1 + screen.x) * innerWidth / 2), y = Math.round((1 - screen.y) * innerHeight / 2);
    if (!halfWidth) {
      label.hidden = false;
      halfWidth = label.offsetWidth / 2;
    }
    const area = activeArea, visible = screen.z >= -1 && screen.z <= 1 &&
      x - halfWidth >= area.left && x + halfWidth <= area.left + area.width &&
      y >= area.top && y <= area.top + area.height;
    const hide = !visible;
    if (label.hidden !== hide) label.hidden = hide;
    if (!visible || (x === lastX && y === lastY)) return;
    label.classList.toggle("below", y - area.top < 38);
    label.style.left = x + "px";
    label.style.top = y + "px";
    lastX = x;
    lastY = y;
  }
  return {select, update};
}

export function bindProjection(api) {
  let frame = 0, last = "";
  const camera = api.camera, body = document.body;
  function align() {
    frame = 0;
    const active = body.classList.contains("viewer-workspace") && !api.walking &&
      body.dataset.navigationMode !== "true" && body.dataset.browseMode !== "patrol" && !api.robots?.planning;
    const area = active && browsingArea();
    activeArea = area || null;
    const x = active ? Math.round((innerWidth - area.width) / 2 - area.left) : 0;
    const y = active ? Math.round((innerHeight - area.height) / 2 - area.top) : 0;
    const key = [innerWidth, innerHeight, x, y].join("/");
    if (key === last) return;
    const hadLayout = Boolean(last);
    last = key;
    if (x || y) camera.setViewOffset(innerWidth, innerHeight, x, y, innerWidth, innerHeight);
    else if (camera.view?.enabled) camera.clearViewOffset();
    if (hadLayout && active) api.refitCampus();
    api.renderNow();
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(align);
  }
  const resize = new ResizeObserver(schedule);
  for (const selector of ["#browser-sidebar", "#selection", "#browser-modebar"]) resize.observe(document.querySelector(selector));
  const observer = new MutationObserver(schedule);
  observer.observe(body, {attributes: true, attributeFilter: ["class", "data-browse-mode", "data-navigation-mode", "data-equipment-stage", "data-robot-mode"]});
  observer.observe(document.querySelector("#walk-hint"), {attributes: true, attributeFilter: ["hidden"]});
  window.addEventListener("resize", schedule);
  align();
  return () => {
    activeArea = null;
    cancelAnimationFrame(frame);
    resize.disconnect();
    observer.disconnect();
    window.removeEventListener("resize", schedule);
    if (camera.view?.enabled) camera.clearViewOffset();
  };
}

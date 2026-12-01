import {courseStatusText, createCourseMirror, readCourse} from "./mani-course-state.js";
import {middleEntrances, perimeterRoute} from "./mani-course-route.js";

// Anchor the marked SOAP area around the workshop, batch preparation and
// cooling aprons. The west and south edges align with the road centerlines.
const west = -145, east = -6, north = -50, south = 86, ground = .23;
// This aisle is clear between the west workshop/conveyor and the east equipment.
const aisleX = -65;
const center = [(west + east) / 2, ground, (north + south) / 2];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const assets = new URL("./assets/", import.meta.url);

function registerCourse(perimeter, entrances) {
  const xs = perimeter.map(point => point[0]), ys = perimeter.map(point => point[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys);
  const middle = entrances ? (entrances[0][0] + entrances[1][0]) / 2 : (x0 + x1) / 2;
  const worldMiddle = entrances ? aisleX : (west + east) / 2;
  const westScale = (worldMiddle - west) / (middle - x0);
  const eastScale = (east - worldMiddle) / (x1 - middle);
  const scaleX = x => x <= middle ? westScale : eastScale;
  const scaleZ = (south - north) / (Math.max(...ys) - y0);
  return {
    point: ([x, y], height = 0) => [worldMiddle + (x - middle) * scaleX(x), ground + height, south - (y - y0) * scaleZ],
    yaw: ([x, , heading]) => Math.atan2(scaleZ * Math.sin(heading), scaleX(x) * Math.cos(heading)),
  };
}

function legPoints(plan, leg) {
  const end = leg?.finish || plan.stations.find(station => station.id === leg?.to)?.xy;
  return leg ? perimeterRoute(plan.perimeter, leg.start, end, leg.direction)?.points || [] : [];
}

function isTraversingMiddle(frame, entrances) {
  if (!frame.leg || !frame.pose || !entrances) return false;
  const from = frame.visited.at(-1), to = frame.leg.to;
  if (!((from === "P5" && to === "P6") || (from === "P6" && to === "P5"))) return false;
  const [x, y] = frame.pose, [top, bottom] = entrances;
  return Math.abs(x - top[0]) < .15 && y < top[1] - .12 && y > bottom[1] + .12;
}

export function createManiCourseScene({three, scene, camera, viewport, loadModel, showMiddleLabel = true}) {
  const {Group, Mesh, CylinderGeometry, BufferGeometry, BufferAttribute, MeshBasicMaterial, Vector3, Box3} = three;
  const group = new Group();
  group.name = "MANI_SOAP_全线巡检";
  scene.add(group);
  const material = (color, options) => new MeshBasicMaterial({color, ...options});
  const ringMaterial = material(0x8ac3c6, {side: 2, toneMapped: false});
  const aisleMaterial = material(0x278a87, {side: 2, transparent: true, opacity: .45, depthWrite: false});
  const observedMaterial = material(0x22ffe0, {side: 2, toneMapped: false});
  const legMaterial = material(0xffd27d, {side: 2, toneMapped: false});
  const stationMaterials = {
    normal: material(0x9dc9d5), next: material(0xffd27d), visited: material(0x22ffe0),
  };
  const vehicle = new Group();
  vehicle.name = "MANI-01_实车定位";
  const beacon = new Mesh(new CylinderGeometry(.65, .65, .065, 24), legMaterial);
  beacon.position.y = .05;
  vehicle.add(beacon);
  group.add(vehicle);
  vehicle.visible = false;
  const labels = document.createElement("div");
  labels.className = "mani-course-labels";
  viewport.append(labels);
  const makeLabel = (text, type) => {
    const node = document.createElement("span");
    node.textContent = text;
    node.className = `mani-course-label mani-course-${type}`;
    node.hidden = true;
    labels.append(node);
    return node;
  };
  const vehicleLabel = makeLabel("MANI-01", "vehicle");
  const areaLabel = makeLabel("MANI · 皂化全线", "area");
  const middleLabel = showMiddleLabel ? makeLabel("P5 ↔ P6 中间直道", "connector") : null;
  const projected = new Vector3(), centerPoint = new Vector3().fromArray(center);
  const trace = new Mesh(new BufferGeometry(), observedMaterial);
  const nextLeg = new Mesh(new BufferGeometry(), legMaterial);
  nextLeg.name = "MANI 计划路段";
  group.add(trace, nextLeg);
  let plan, placement, stationNodes = [], lastFrame, displayedPose, blend, lastTrail, lastLegKey, lastStationsKey;
  let visible = true, middlePreview = false, entrances, middlePoint;

  function geometry(mesh, pairs, width, height) {
    const vertices = [];
    for (const [a, b] of pairs) {
      const [ax, y, az] = placement.point(a, height);
      const [bx, , bz] = placement.point(b, height);
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (!length) continue;
      const nx = -dz / length * width / 2, nz = dx / length * width / 2;
      const A = [ax + nx, y, az + nz], B = [ax - nx, y, az - nz];
      const C = [bx + nx, y, bz + nz], D = [bx - nx, y, bz - nz];
      vertices.push(...A, ...B, ...C, ...B, ...D, ...C);
    }
    const nextGeometry = new BufferGeometry();
    nextGeometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
    mesh.geometry.dispose();
    mesh.geometry = nextGeometry;
    mesh.visible = vertices.length > 0;
  }

  function setPlan(next) {
    if (plan || !next?.sizeM?.every(value => Number.isFinite(value) && value > 0) ||
        next.sizeM.length !== 2 || !next.stations?.length || !next.perimeter?.length) return;
    plan = next;
    entrances = plan.revision === "six-fixed-v1" ? middleEntrances(plan) : null;
    placement = registerCourse(plan.perimeter, entrances);
    if (entrances) {
      const [a, b] = entrances;
      if (middleLabel) middlePoint = new Vector3().fromArray(placement.point([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
      const aisle = new Mesh(new BufferGeometry(), aisleMaterial);
      aisle.name = "MANI P5-P6 中间通道";
      geometry(aisle, [[a, b]], 3.4, .018);
      const line = new Mesh(new BufferGeometry(), ringMaterial);
      line.name = "MANI P5-P6 中心线";
      geometry(line, [[a, b]], .52, .028);
      group.add(aisle, line);
    }
    const perimeter = new Mesh(new BufferGeometry(), ringMaterial);
    const samples = plan.perimeter;
    geometry(perimeter, samples.map((point, index) => [point, samples[(index + 1) % samples.length]]), .52, .025);
    group.add(perimeter);
    const dot = new CylinderGeometry(.61, .67, .15, 16);
    stationNodes = plan.stations.map(station => {
      const mesh = new Mesh(dot, stationMaterials.normal);
      mesh.position.fromArray(placement.point(station.xy, .07));
      group.add(mesh);
      return {id: station.id, mesh, label: makeLabel(station.id, "station")};
    });
    loadModel(new URL("mani-course-robot.glb", assets).href).then(model => {
      const box = new Box3().setFromObject(model), origin = box.getCenter(new Vector3());
      const scale = 2.7 / (box.max.x - box.min.x);
      model.scale.multiplyScalar(scale);
      model.position.set(-origin.x * scale, -box.min.y * scale + .03, -origin.z * scale);
      vehicle.add(model);
      beacon.visible = false;
    }).catch(error => console.warn("MANI 三维车体载入失败", error));
    return true;
  }

  function setPose(pose) {
    displayedPose = pose;
    vehicle.visible = !!pose;
    if (pose) {
      vehicle.position.fromArray(placement.point(pose, .045));
      vehicle.rotation.y = placement.yaw(pose);
    }
  }

  function tick(now, frame) {
    if (!plan || !visible) return false;
    let dirty = false;
    const pose = frame.pose;
    const valid = pose?.[0] >= 0 && pose?.[0] <= plan.sizeM[0] && pose?.[1] >= 0 && pose?.[1] <= plan.sizeM[1];
    if (frame.pose !== lastFrame?.pose || frame.runId !== lastFrame?.runId) {
      const canBlend = valid && displayedPose && frame.runId === lastFrame?.runId && frame.status === "moving" &&
        lastFrame?.status === "moving" && frame.lastPoseAt - lastFrame.lastPoseAt <= 1300 && distance(displayedPose, pose) <= .30;
      blend = canBlend ? {from: displayedPose, since: now,
        turn: Math.atan2(Math.sin(pose[2] - displayedPose[2]), Math.cos(pose[2] - displayedPose[2]))} : null;
      if (!blend) setPose(valid ? pose : null);
      dirty = true;
    }
    if (blend) {
      const t = frame.status === "moving" ? Math.min(1, (now - blend.since) / 240) : 1;
      setPose(t === 1 ? pose : [
        blend.from[0] + t * (pose[0] - blend.from[0]),
        blend.from[1] + t * (pose[1] - blend.from[1]),
        blend.from[2] + t * blend.turn,
      ]);
      if (t === 1) blend = null;
      dirty = true;
    }
    if (lastTrail !== frame.trail) {
      const points = frame.trail.points;
      geometry(trace, points.flatMap((point, i) => i && point.connected ? [[points[i - 1].pose, point.pose]] : []), .74, .047);
      lastTrail = frame.trail;
      dirty = true;
    }
    const throughMiddle = (middlePreview && !frame.active && entrances) || isTraversingMiddle(frame, entrances);
    const legKey = throughMiddle ? "P5→P6" : JSON.stringify(frame.leg);
    if (legKey !== lastLegKey) {
      const points = throughMiddle ? entrances : legPoints(plan, frame.leg);
      geometry(nextLeg, points.slice(1).map((point, i) => [points[i], point]), .66, .038);
      lastLegKey = legKey;
      dirty = true;
    }
    const stationsKey = frame.visited.join() + "/" + frame.next;
    if (stationsKey !== lastStationsKey) {
      for (const station of stationNodes) {
        const status = frame.visited.includes(station.id) ? "visited" : frame.next === station.id ? "next" : "normal";
        station.mesh.material = stationMaterials[status];
        station.label.dataset.pointStatus = status;
      }
      lastStationsKey = stationsKey;
      dirty = true;
    }
    if (lastFrame?.status !== frame.status) {
      vehicleLabel.dataset.sync = frame.status;
      dirty = true;
    }
    lastFrame = frame;
    return dirty;
  }

  function project(node, position, offset) {
    projected.copy(position);
    projected.y += offset;
    projected.project(camera);
    node.hidden = Math.abs(projected.x) > .98 || Math.abs(projected.y) > .98 || Math.abs(projected.z) >= 1;
    if (!node.hidden) {
      node.style.left = `${(projected.x + 1) * 50}%`;
      node.style.top = `${(1 - projected.y) * 50}%`;
    }
  }

  return {
    setPlan, tick,
    setMiddlePreview(show) { middlePreview = show; },
    setVisible(show) {
      if (visible === show) return;
      visible = show;
      group.visible = show;
      labels.hidden = !show;
      if (!show) {
        lastFrame = null;
        blend = null;
      }
    },
    project() {
      if (!plan || !visible) return;
      const near = camera.position.distanceToSquared(centerPoint) < 380 ** 2;
      if (middleLabel) {
        if (near && middlePoint) project(middleLabel, middlePoint, 4);
        else middleLabel.hidden = true;
      }
      areaLabel.hidden = true;
      for (const {label, mesh} of stationNodes) {
        if (near) project(label, mesh.position, 1.1);
        else label.hidden = true;
      }
      if (vehicle.visible && near) project(vehicleLabel, vehicle.position, 2.9);
      else vehicleLabel.hidden = true;
    },
    cameraPose(mode, aspect) {
      if (mode === "vehicle" && vehicle.visible) {
        const {x, y, z} = vehicle.position;
        return {at: [x, y + .7, z], pos: [x + 7, y + 13, z + 12]};
      }
      const spread = Math.max(1, 1.20 / Math.max(.5, aspect));
      return {at: center.slice(), pos: [center[0] + 2, center[1] + 249 * spread, center[2] + 24 * spread]};
    },
    get vehiclePosition() { return vehicle.visible ? vehicle.position : null; },
  };
}

export function watchCampusCourse({layer, status, route, visible, invalidate}) {
  const mirror = createCourseMirror();
  let pending = false, havePlan = false, planPending = false;
  async function poll() {
    if (!visible() || pending) return;
    if (!havePlan && !planPending) {
      planPending = true;
      readCourse("/stations").then(plan => {
        havePlan = !!layer.setPlan(plan);
        invalidate();
      }).catch(() => {}).finally(() => { planPending = false; });
    }
    pending = true;
    try {
      mirror.update(await readCourse("/state"), true);
    } catch {
      mirror.update(null, false);
    } finally {
      pending = false;
      invalidate();
    }
  }
  const timer = setInterval(poll, 450);
  window.addEventListener("pagehide", event => { if (!event.persisted) clearInterval(timer); });
  poll();
  return {
    get active() { return mirror.frame().active; },
    get ready() { return havePlan; },
    tick(now) {
      const frame = mirror.frame(now);
      const label = courseStatusText[frame.status];
      if (status.textContent !== label) {
        status.textContent = label;
        status.dataset.sync = frame.status;
      }
      const detail = frame.order.length ? `${frame.order.join(" → ")}  ·  ${frame.visited.length}/${frame.order.length} 已到点` : "";
      if (route.textContent !== detail) route.textContent = detail;
      return layer.tick(now, frame);
    },
  };
}

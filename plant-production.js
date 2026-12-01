import {createTraceView} from "./process-trace-view.js";
import {linkService, serviceLabels, portName} from "./equipment-process.js";
// Presentation-only animation of the V7.1 campus. Coordinates here are metres, Y up.
const preference = "chempatrol.productionMotion.playing"
const halfPi = Math.PI / 2

function readPlaying() {
  try {
    const value = sessionStorage.getItem(preference)
    if (value !== null) return value === "true"
  } catch {}
  return !matchMedia("(prefers-reduced-motion: reduce)").matches
}

// Follow the right-hand lane through each intersection, including the turn arc.
function roadLoop(west, east, north, south, radius) {
  let x = west + radius, z = south, heading = halfPi, length = 0
  const legs = [], stops = []
  function add(distance, curvature = 0) {
    const leg = { x, z, heading, start: length, distance, curvature }
    legs.push(leg)
    const end = point(leg, distance)
    x = end.x; z = end.z; heading = end.heading; length += distance
  }
  function point(leg, d) {
    const h = leg.heading, k = leg.curvature, turn = h + d * k
    return {
      x: leg.x + (k ? (Math.cos(h) - Math.cos(turn)) / k : d * Math.sin(h)),
      z: leg.z + (k ? (Math.sin(turn) - Math.sin(h)) / k : d * Math.cos(h)),
      heading: turn
    }
  }
  for (let side = 0; side < 4; side++) {
    add((side % 2 ? south - north : east - west) - 2 * radius)
    if (side % 2 === 0) stops.push(length - 8)
    add(halfPi * radius, 1 / radius)
  }
  return {
    length, stops,
    at(distance) {
      const d = distance % length
      const leg = legs.find(item => d < item.start + item.distance) || legs.at(-1)
      return point(leg, d - leg.start)
    }
  }
}

function softShadow(three) {
  const size = 32, rgba = new Uint8Array(size * size * 4)
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const x = (col + .5) / size * 2 - 1, y = (row + .5) / size * 2 - 1
    const k = 4 * (row * size + col)
    rgba[k] = 25; rgba[k + 1] = 30; rgba[k + 2] = 32
    rgba[k + 3] = Math.round(105 * Math.max(0, 1 - x ** 4 - y ** 4) ** 2)
  }
  const map = new three.DataTexture(rgba, size, size, three.RGBAFormat)
  map.minFilter = map.magFilter = three.LinearFilter
  map.needsUpdate = true
  return map
}

// The GLB batches by material. Keep the original attributes for picking and restore
// them on disposal. Only vertices belonging to each rotating part are transformed.
function rotatingParts(mesh, axisA, axisB, locate, cleanup) {
  const original = mesh.geometry
  const geometry = original.clone()
  const pos = geometry.attributes.position, normal = geometry.attributes.normal
  const groups = new Map()
  for (let i = 0; i < pos.count; i++) {
    const xyz = [pos.getX(i), pos.getY(i), pos.getZ(i)]
    const pivot = locate(...xyz)
    if (!pivot) continue
    if (!groups.has(pivot)) groups.set(pivot, [])
    const n = [normal.getX(i), normal.getY(i), normal.getZ(i)]
    groups.get(pivot).push([i, xyz[axisA] - pivot[0], xyz[axisB] - pivot[1], n[axisA], n[axisB]])
  }
  mesh.geometry = geometry
  cleanup.push(() => { mesh.geometry = original; geometry.dispose() })
  return angle => {
    for (const [pivot, points] of groups) {
      const a = angle * (pivot[2] ?? 1), cos = Math.cos(a), sin = Math.sin(a)
      for (const [i, x, y, nx, ny] of points) {
        pos.setComponent(i, axisA, pivot[0] + cos * x - sin * y)
        pos.setComponent(i, axisB, pivot[1] + sin * x + cos * y)
        normal.setComponent(i, axisA, cos * nx - sin * ny)
        normal.setComponent(i, axisB, sin * nx + cos * ny)
      }
    }
    pos.needsUpdate = normal.needsUpdate = true
  }
}

function roadVehicle(three, root, layer, model, route, start, speed, setup, shadowMap, movingShadows, cleanup) {
  const source = root.getObjectByName(model)
  if (!source) return null
  const carrier = new three.Group(), body = new three.Group()
  carrier.name = "Production_" + model
  for (const part of source.children) {
    if (!part.isMesh || !setup.body(part.material.name)) continue
    const mesh = part.clone(false)
    mesh.castShadow = movingShadows
    body.add(mesh)
  }
  body.position.set(-setup.center[0], -setup.floor, -setup.center[1])
  const shadowGeometry = new three.PlaneGeometry(...setup.shadow)
  const shadowMaterial = new three.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, toneMapped: false })
  const shadow = new three.Mesh(shadowGeometry, shadowMaterial)
  shadow.raycast = () => {}
  shadow.rotation.x = -halfPi
  shadow.position.y = .014
  carrier.add(shadow, body)
  layer.add(carrier)
  cleanup.push(() => { shadowGeometry.dispose(); shadowMaterial.dispose() })

  const wheels = [], pivot = setup.axles.map(z => [setup.hubY, z])
  for (const part of body.children) {
    const rubber = /[Rr]ubber|gasket/.test(part.material.name)
    const hub = setup.hubs && /aluminium/.test(part.material.name)
    if (!rubber && !hub) continue
    wheels.push(rotatingParts(part, 1, 2, (x,y,z) => {
      if (hub && y > setup.hubY + .26) return null
      return pivot.reduce((a,b) => Math.abs(a[1]-z) < Math.abs(b[1]-z) ? a : b)
    }, cleanup))
  }
  let distance = start, velocity = speed, dwell = 0
  let nextStop = route.stops.find(station => station > distance) ?? route.stops[0] + route.length
  function place() {
    const p = route.at(distance)
    carrier.position.set(p.x, .066, p.z)
    carrier.rotation.y = p.heading
  }
  place()
  return {
    carrier,
    save: () => ({distance,velocity,dwell,nextStop}),
    restore(state) {
      ({distance,velocity,dwell,nextStop} = state); place()
      for (const rotate of wheels) rotate(distance / setup.radius)
    },
    advance(dt, camera) {
      if (dwell > 0) { dwell = Math.max(0,dwell-dt); return }
      const remaining = nextStop - distance
      velocity = Math.min(speed, velocity + 1.35 * dt, Math.sqrt(2 * 1.7 * Math.max(0, remaining)))
      distance += Math.min(remaining, velocity * dt)
      if (nextStop - distance < .012) {
        distance = nextStop; velocity = 0; dwell = setup.stopTime
        const lap = Math.floor(nextStop / route.length)
        nextStop = route.stops.map(stop => lap * route.length + stop).find(stop => stop > distance + .02) ?? (lap+1)*route.length + route.stops[0]
      }
      place()
      if (camera.position.distanceToSquared(carrier.position) < 95**2) {
        for (const rotate of wheels) rotate(distance / setup.radius)
      }
    }
  }
}

function railPatrols(three, root, layer, specs, makeMotion, movingShadows) {
  const list = []
  for (const [i,spec] of specs.entries()) {
    if (spec.type !== "hanging" || !makeMotion || !spec.route?.length) continue
    const source = root.getObjectByName(spec.root)
    if (!source) continue
    const space = new three.Group(), copy = source.clone(true)
    // Object3D.clone serializes userData. Rebuild each moving world-space box on its own mesh.
    copy.traverse(part => {
      if (!part.isMesh) return
      delete part.userData.physicsBox
      delete part.userData.equipment_tag
      part.castShadow = movingShadows
    })
    space.name = "Production_" + spec.id
    source.parent.updateWorldMatrix(true,false)
    space.matrix.copy(source.parent.matrixWorld); space.matrixAutoUpdate = false
    copy.visible = true
    space.add(copy); layer.add(space); space.updateWorldMatrix(true,true)
    const robot = makeMotion(spec,space)
    const mission = spec.missions?.find(m => m.id !== "all")
    if (mission) robot.loadMission(mission.id)
    robot.start()
    // Stagger the visual runs so that arrival and observation do not occur in unison.
    robot.advance(4 + i * 3.4)
    const initialVisible = source.visible
    list.push({
      id: spec.id, object:space,
      save: () => ({distance:robot.distance,nextIndex:robot.nextIndex,dwell:robot.dwell,completed:robot.completed,running:robot.running}),
      restore(state) { Object.assign(robot,state); robot.setPose(0,true) },
      show(value) { source.visible = value ? false : initialVisible; space.visible = value },
      advance(dt) {
        if (robot.completed) robot.start()
        robot.advance(dt)
      }
    })
  }
  return list
}

const belts = {
  CV101: [[0,-1],[1,0],[0,-1],[-1,0]],
  "CV-201": [[-1,0],[-1,0],[0,-1]],
  "CV-301": [[0,-1],[1,0],[0,-1]],
  "CV-401": [[-1,0],[-1,0]]
}

function surfaceMotion(mesh, beltDirection, cleanup) {
  const base = mesh.material, material = base.clone()
  const clock = { value: 0 }
  const {basinSection, basinWake, beltLoop, utilityFan} = mesh.geometry.userData
  const kind = utilityFan ? "utility-fan" : beltLoop ? "belt-loop" : beltDirection ? "belt" : basinSection ? "basin-water" : basinWake ? "basin-wake" : "aeration"
  material.customProgramCacheKey = () => "plant-production-" + kind
  material.onBeforeCompile = shader => {
    shader.uniforms.uPlantTime = clock
    if(utilityFan){
      // The two rotors share one draw. Their local centres are measured from the fan rings.
      const [[ax,az],[bx,bz]]=utilityFan
      shader.uniforms.uFanCentres={value:{x:ax,y:az,z:bx,w:bz}}
      shader.vertexShader = "uniform float uPlantTime;\nuniform vec4 uFanCentres;\n" + shader.vertexShader
        .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nfloat fanAngle=uPlantTime*1.85; mat2 fanRotation=mat2(cos(fanAngle),sin(fanAngle),-sin(fanAngle),cos(fanAngle)); objectNormal.xz=fanRotation*objectNormal.xz;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvec2 fanCentre=distance(position.xz,uFanCentres.xy)<distance(position.xz,uFanCentres.zw)?uFanCentres.xy:uFanCentres.zw; transformed.xz=fanCentre+fanRotation*(position.xz-fanCentre);")
      return
    }
    shader.vertexShader = "uniform float uPlantTime;\nvarying float vPlantPhase;\n" + shader.vertexShader
    if (beltLoop) {
      // Authored UV distance continues around both pulleys and back along the return strand.
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>",
        "#include <begin_vertex>\nvPlantPhase = uv.x - uPlantTime * 1.18;")
    } else if (beltDirection) {
      shader.uniforms.uPlantAxis = { value: { x:beltDirection[0], y:beltDirection[1] } }
      shader.vertexShader = "uniform vec2 uPlantAxis;\n" + shader.vertexShader.replace("#include <begin_vertex>",
        "#include <begin_vertex>\nvPlantPhase = dot(position.xz, uPlantAxis) - uPlantTime * 1.18;")
    } else if (basinSection) {
      // Move the shared ripple map without changing the stored water level or reallocating geometry.
      shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>",
        "#include <uv_vertex>\n#ifdef USE_NORMALMAP\n vNormalMapUv += vec2(.014,-.009) * uPlantTime;\n#endif")
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>",
        "#include <begin_vertex>\nvPlantPhase = .22 * sin(position.x*.59 + position.z*.47 + uPlantTime*.7);")
    } else {
      shader.uniforms.uSurfaceLift = { value: basinWake ? .004 : .073 }
      shader.vertexShader = "uniform float uSurfaceLift;\n" + shader.vertexShader
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>",
        "#include <begin_vertex>\nvPlantPhase = sin(position.x * 1.04 + uPlantTime * 1.7) * cos(position.z * .71 - uPlantTime * 1.23);\ntransformed.y += vPlantPhase * uSurfaceLift;")
    }
    if (beltDirection) shader.uniforms.uBeltPitch = {value:beltLoop?.pitch ?? 2.8}
    shader.fragmentShader = (beltDirection ? "uniform float uBeltPitch;\n" : "") + "varying float vPlantPhase;\n" + shader.fragmentShader.replace("#include <color_fragment>", beltDirection
      ? "#include <color_fragment>\nfloat seam = 1.0 - smoothstep(.014, .035 + fwidth(vPlantPhase)*.3, abs(fract(vPlantPhase / uBeltPitch + .5) - .5));\ndiffuseColor.rgb *= 1.0 + seam * .31;"
      : "#include <color_fragment>\ndiffuseColor.rgb *= .97 + .14 * vPlantPhase;")
  }
  mesh.material = material
  cleanup.push(() => { mesh.material = base; material.dispose() })
  mesh.geometry.computeBoundingSphere()
  const anchor = mesh.localToWorld(mesh.geometry.boundingSphere.center.clone())
  return { clock, anchor, mesh }
}

function visibleSurface(hit) {
  for (let o = hit.object; o; o=o.parent) if (!o.visible) return false
  const m = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex || 0] : hit.object.material
  return m?.opacity !== 0 && !m?.clippingPlanes?.some(plane => plane.distanceToPoint(hit.point) < -.001)
}

function pipeFlows(three, root, connections, layer, readout, cleanup) {
  const links = new Map(), meshes = []
  for (const [i,c] of connections.entries()) {
    if (!c.points?.length) continue
    const node = root.getObjectByName("LINE_"+String(i).padStart(3,"0")+"_"+c.source+"_"+c.target)
    node?.traverse(part => { if (part.isMesh) { links.set(part,c); meshes.push(part) } })
  }
  const traceMeshes = [];
  function clearTrace() {
    for (const surface of traceMeshes.splice(0)) { surface.removeFromParent(); surface.material.dispose() }
  }
  function trace(tag, selectedLink, route) {
    clear(); clearTrace();
    let activeMesh;
    for (const [mesh,link] of links) {
      if (link.source !== tag && link.target !== tag) continue;
      if (route && link!==selectedLink) continue;
      const service = linkService(link);
      const color = ({process:0x57decb, supply:0xeab869, drain:0xa99ccb})[service] || 0x96b4c3;
      const surface = new three.Mesh(mesh.geometry, new three.MeshBasicMaterial({color, transparent:true, opacity:link === selectedLink ? .86 : .46, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
      surface.raycast = () => {}; mesh.add(surface); traceMeshes.push(surface);
      if (link === selectedLink) activeMesh = mesh;
    }
    if (activeMesh) select(activeMesh);
  }
  const markers = new three.Group(), up = new three.Vector3(0,1,0)
  const cone = new three.ConeGeometry(.30, .96, 8)
  const paint = new three.MeshBasicMaterial({color:0x80d9d0, toneMapped:false})
  for (let i=0;i<8;i++) {
    const arrow = new three.Mesh(cone,paint)
    arrow.raycast = () => {}
    markers.add(arrow)
  }
  markers.name = "Production_pipe_flow"; markers.visible = false; layer.add(markers)
  let selected = null, segments = [], length = 0, count = 0, elapsed = 0, highlights = []
  function clear() {
    for (const [mesh,original,highlight] of highlights) { mesh.material = original; highlight.dispose() }
    highlights = []; selected = null; markers.visible = false; readout.hidden = true; readout.textContent = ""
  }
  function advance(dt) {
    if (!selected) return
    elapsed += dt
    for (let i=0;i<count;i++) {
      const d = ((i+.5)*length/count + elapsed*2.1) % length
      const seg = segments.find(s => d < s.end) || segments.at(-1)
      const marker = markers.children[i]
      marker.position.copy(seg.from).addScaledVector(seg.tangent, d-seg.start)
      marker.quaternion.setFromUnitVectors(up,seg.tangent)
    }
  }
  function select(object) {
    const link = links.get(object)
    if (link && selected === link) return true
    clear()
    if (!link) return false
    const pts = link.points.map(p => new three.Vector3(p[0],p[2],-p[1]))
    segments = []; length = 0
    for (let i=1;i<pts.length;i++) {
      const delta = pts[i].clone().sub(pts[i-1]), span = delta.length()
      if (span < .01) continue
      segments.push({from:pts[i-1],tangent:delta.multiplyScalar(1/span),start:length,end:length+span}); length += span
    }
    if (!length) return false
    selected = link; elapsed = 0; count = Math.min(markers.children.length, Math.max(1,Math.floor(length/5)))
    markers.children.forEach((m,i) => { m.visible = i<count })
    const service=linkService(link);
    paint.color.set(service==="supply"?0xedbd73:service==="drain"?0xa5a6ce:service==="utility"?0x9fbbc6:0x80d9d0);
    for (const [mesh,ref] of links) if (ref === link) {
      const original = mesh.material, highlight = original.clone()
      highlight.color.lerp(paint.color,.62)
      if (highlight.emissive) highlight.emissive.copy(paint.color).multiplyScalar(.15)
      mesh.material = highlight; highlights.push([mesh,original,highlight])
    }
    markers.visible = true
    readout.textContent = serviceLabels[service]+"　"+link.source+" "+portName(link.source_port)+" → "+link.target+" "+portName(link.target_port)
      +(service==="drain"?" · 接口示意":" · 流向示意");
    // A registered closed drain is a possible route, not continuously running production.
    if (service==="drain") markers.visible=false;
    readout.hidden = false;
    advance(0)
    return true
  }
  function pickRay(ray) {
    const candidates = ray.intersectObjects(meshes,false).filter(visibleSurface)
    if (!candidates.length) return select(null)
    const far = ray.far
    try {
      ray.far = Math.min(far,candidates[0].distance+.01)
      return select(ray.intersectObjects([root,layer],true).find(visibleSurface)?.object)
    } finally { ray.far = far }
  }
  cleanup.push(() => { clear(); clearTrace(); cone.dispose(); paint.dispose() })
  return { select, pickRay, clear, advance, trace, clearTrace, get active(){return Boolean(selected)} }
}

export function createPlantProduction({three, root, scene, camera, controls, renderer, metadata, makeMotion, button, viewport, sharedState}) {
  const layer = new three.Group(), cleanup = []
  layer.name = "Production_simulation"; scene.add(layer)
  root.updateWorldMatrix(true,true)
  const readout = document.createElement("output")
  readout.className = "plant-flow-readout"; readout.hidden = true
  viewport.append(readout)
  const shadow = softShadow(three)
  const movingShadows = renderer.shadowMap.enabled && renderer.shadowMap.autoUpdate
  const tanker = roadVehicle(three,root,layer,"Loading_vehicle_1",roadLoop(113.68,241.32,-61.32,87.32,14.65),30,4.2,{
    center:[151,62.45],floor:.25, axles:[57.8,59.2,67.2],hubY:.8,radius:.55,
    shadow:[3.4,13.8],stopTime:3.4,hubs:true,body:() => true
  },shadow,movingShadows,cleanup)
  const service = roadVehicle(three,root,layer,"Electrical_maintenance_van",roadLoop(-242,-143,-62,88,6.5),193,3.3,{
    center:[228,147],floor:.34, axles:[145.40,148.60],hubY:.73,radius:.39,shadow:[2.6,5.9],
    stopTime:2.6,body:name => !/paving|[Rr]oad marking/.test(name)
  },shadow,movingShadows,cleanup)
  const vehicles = [tanker,service].filter(Boolean)
  const robots = railPatrols(three,root,layer,metadata.inspection_robots?.robots || [],makeMotion,movingShadows)
  const fan = root.getObjectByName("AC-601_7")
  // One of the four rotor assemblies stays stationary in this presentation.
  const pivots = [[53.71,-120.5,1.83],[53.71,-109.5,1.72],[68.29,-109.5,1.93]]
  const fanAnchor = new three.Vector3(61,12.7,-115)
  const turnFan = fan && rotatingParts(fan,0,2,(x,y,z) =>
    x<61 ? pivots[z< -115 ? 0:1] : z> -115 ? pivots[2] : null,cleanup)
  const surfaces = []
  root.traverse(mesh => {
    if (!mesh.isMesh) return
    if (mesh.geometry.userData.utilityFan || mesh.geometry.userData.basinSection || mesh.geometry.userData.basinWake || mesh.material.name === "V62 aeration foam")
      surfaces.push(surfaceMotion(mesh,null,cleanup))
    if (mesh.material.name !== "V62 graphite conveyor belt") return
    const match = /^(CV101|CV-201|CV-301|CV-401)_belt(?:_and_rollers)?_(\d+)$/.exec(mesh.parent.name)
    if (match && belts[match[1]]?.[match[2]]) surfaces.push(surfaceMotion(mesh,belts[match[1]][match[2]],cleanup))
  })
  const flow = pipeFlows(three,root,metadata.connections || [],layer,readout,cleanup)
  let playing = readPlaying(), exclusive = false, manualPatrol = false, age = 0, dirty = true, disposed = false
  // The dashboard and its embedded browser take turns drawing the same campus.
  // Transfer the presentation poses only when ownership changes, including paused frames.
  function capture() {
    return {age,traffic:vehicles.map(v=>v.save()),patrols:Object.fromEntries(robots.map(r=>[r.id,r.save()]))}
  }
  function acquire() {
    if (!sharedState || sharedState.read === capture) return
    const state = sharedState.read?.() ?? sharedState.last
    if (state) {
      age = state.age
      vehicles.forEach((v,i) => { if (state.traffic[i]) v.restore(state.traffic[i]) })
      robots.forEach(r => { if (state.patrols[r.id]) r.restore(state.patrols[r.id]) })
      if (turnFan) turnFan(age)
      surfaces.forEach(surface => { surface.clock.value = age })
    }
    sharedState.read = capture; sharedState.last = null; dirty = true
  }
  function syncButton() {
    button.disabled = false
    button.textContent = playing ? "生产仿真 · 播放中" : "生产仿真 · 已暂停"
    button.setAttribute("aria-pressed",String(playing))
    button.title = (playing ? "暂停" : "继续")+"模拟生产动态；点选工艺管线可查看模拟流向"
    button.classList.toggle("active",playing)
  }
  function toggle() {
    playing = !playing; dirty = true; syncButton()
    try { sessionStorage.setItem(preference,String(playing)) } catch {}
  }
  function syncStorage(e) {
    if (e.key === preference) { playing = readPlaying(); dirty = true; syncButton() }
  }
  function clearFlow() { if (flow.active) { flow.clear(); dirty = true } }
  function onEscape(e) { if (e.key === "Escape") clearFlow() }
  button.addEventListener("click",toggle)
  window.addEventListener("storage",syncStorage)
  window.addEventListener("keydown",onEscape)
  robots.forEach(robot => robot.show(true))
  acquire()
  syncButton()
  function tick(dt, focused = false, inspectingPatrol = false) {
    if (disposed) return false
    acquire()
    if (focused !== exclusive || inspectingPatrol !== manualPatrol) {
      exclusive = focused; manualPatrol = inspectingPatrol; layer.visible = !focused
      button.hidden = focused
      robots.forEach(robot => robot.show(!focused && !manualPatrol))
      if (focused) clearFlow()
      dirty = true
    }
    const redraw = dirty; dirty = false
    if (!playing || exclusive || dt <= 0) return redraw
    // Both callers already schedule a frame. Use the elapsed time from that same clock.
    const step = dt
    age += step
    for (const vehicle of vehicles) vehicle.advance(step,camera)
    if (!manualPatrol) for (const robot of robots) robot.advance(step)
    if (turnFan && camera.position.distanceToSquared(fanAnchor)<145**2) turnFan(age)
    for (const surface of surfaces) if (surface.mesh.visible && camera.position.distanceToSquared(surface.anchor)<170**2) surface.clock.value = age
    flow.advance(step)
    return true
  }
  function select(object) { if (exclusive) return false; dirty = true; return flow.select(object) }
  function pickRay(ray) { if (exclusive) return false; dirty = true; return flow.pickRay(ray) }
  function transportView() {
    if (!tanker) return null
    const {x,z} = tanker.carrier.position
    return {name:"厂内运输 · 罐车",pos:[x+24,24,z+30],at:[x,3,z],spread:56,roof:true,fov:43}
  }
  function dispose() {
    if (disposed) return
    disposed = true
    traceView?.reset();
    if (sharedState?.read === capture) { sharedState.last = capture(); sharedState.read = null }
    button.removeEventListener("click",toggle); window.removeEventListener("storage",syncStorage); window.removeEventListener("keydown",onEscape)
    robots.forEach(robot => robot.show(false))
    for (const release of cleanup.reverse()) release()
    shadow.dispose(); scene.remove(layer); readout.remove()
  }
  let traceView;
  function traceConnections(tag,link,route=false,hide=true) {
    traceView ??= createTraceView({three,root,scene,camera,controls,renderer,connections:metadata.connections || [],
      vehicles:[...vehicles.map(v=>v.carrier),...robots.map(r=>r.object)]});
    flow.trace(tag,link,route); dirty=true;
    return traceView.configure(tag,link,route,hide);
  }
  function endTrace() { traceView?.reset(); flow.clearTrace(); clearFlow(); dirty = true }
  return { tick, select, pickRay, clearFlow, traceConnections, endTrace, get traceView(){return traceView?.active ? traceView : null}, transportView, dispose, layer, get timeSeconds(){return age} }
}

export const airCoolerView = {name:"空冷器 AC-601 · 风机组",pos:[80,33,-93],at:[60.9,10.5,-114.8],fov:39,spread:40,roof:true}


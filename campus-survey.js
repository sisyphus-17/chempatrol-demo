// The original scene remains authoritative for picking, simulation and close inspection.
// The survey index contains only alternate triangle indices into the installed campus GLB.
const indexUrl = new URL("./assets/campus-survey-index.bin.gz", import.meta.url);
let indexRequest;

export function campusGeometryHash(position, indices) {
  const bits = new Uint32Array(position.buffer, position.byteOffset, position.length);
  let hash = 2166136261;
  for (let n = 0; n < 12; n++) {
    hash = Math.imul(hash ^ bits[Math.floor((bits.length - 1) * n / 11)], 16777619);
    hash = Math.imul(hash ^ indices[Math.floor((indices.length - 1) * n / 11)], 16777619);
  }
  return hash >>> 0;
}

async function readIndices() {
  const response = await fetch(indexUrl);
  if (!response.ok) throw Error("Campus survey index " + response.status);
  let buffer = await response.arrayBuffer();
  if (new Uint8Array(buffer)[0] === 31) {
    buffer = await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }
  const header = new DataView(buffer), indices = new Map();
  if (header.getUint32(0) !== 0x434c4431) throw Error("Invalid campus survey index");
  let offset = 4;
  while (offset < buffer.byteLength) {
    const vertices = header.getUint32(offset, true), original = header.getUint32(offset + 4, true);
    const hash = header.getUint32(offset + 8, true), length = header.getUint32(offset + 12, true);
    const Type = vertices < 65536 ? Uint16Array : Uint32Array;
    const values = new Type(buffer, offset + 16, length);
    indices.set([vertices, original, hash].join("/"), values);
    offset += 16 + Math.ceil(values.byteLength / 4) * 4;
  }
  return indices;
}

function collect(root, indices) {
  const cells = new Map(), queue = [];
  root.updateWorldMatrix(true, true);
  root.traverse(source => {
    if (!source.isMesh || source.isSkinnedMesh || source.isInstancedMesh || source.morphTargetInfluences ||
        !source.userData.physicsBox?.isBox3 || Object.hasOwn(source, "onBeforeRender")) return;
    const shape = source.geometry, paint = source.material, fields = shape.attributes;
    if (!paint?.isMeshStandardMaterial || paint.transparent || paint.transmission || !shape.index ||
        !fields.normal || Object.keys(fields).some(k => !["position", "normal", "uv", "color"].includes(k)) ||
        Object.values(fields).some(a => a.isInterleavedBufferAttribute || a.array?.constructor.name !== "Float32Array") ||
        shape.drawRange.start !== 0 || Number.isFinite(shape.drawRange.count) ||
        source.matrixWorld.determinant() <= 0 || paint.customProgramCacheKey().startsWith("plant-production-")) return;
    const hash = campusGeometryHash(fields.position.array, shape.index.array);
    const lod = indices.get([fields.position.count, shape.index.count, hash].join("/"));
    // A future replacement model can use the ordinary renderer until its own index is built.
    if (!lod && shape.index.count > 3600) return;
    const index = lod || shape.index.array;
    const {min, max} = source.userData.physicsBox;
    const key = [paint.id, !!fields.uv, fields.color?.itemSize || 0, source.castShadow, source.receiveShadow,
      source.renderOrder, Math.floor((min.x + max.x) / 240), Math.floor((min.z + max.z) / 240)].join("/");
    let cell = cells.get(key);
    if (!cell || cell.count + index.length > 66000) {
      cell = {parts: [], count: 0};
      cells.set(key, cell);
      queue.push(cell);
    }
    cell.parts.push({source, shape, index, lod: !!lod, matrix: source.matrixWorld.clone()});
    cell.count += index.length;
  });
  return queue.filter(cell => cell.parts.length > 1 || cell.parts[0].lod);
}

function buildCell(three, cell) {
  const members = cell.parts, first = members[0].source;
  const capacity = members.reduce((n, p) => n + Math.min(p.index.length, p.shape.attributes.position.count), 0);
  const pos = new Float32Array(capacity * 3), normals = new Float32Array(capacity * 3);
  const uv = first.geometry.attributes.uv && new Float32Array(capacity * 2);
  const channels = first.geometry.attributes.color?.itemSize || 0;
  const colors = channels && new Float32Array(capacity * channels);
  const AllIndices = capacity < 65536 ? Uint16Array : Uint32Array;
  const all = new AllIndices(cell.count);
  let cursor = 0, size = 0;
  for (const part of members) {
    const fields = part.shape.attributes, points = fields.position.array, vectors = fields.normal.array;
    const remap = new Uint32Array(fields.position.count);
    const transform = part.matrix.elements;
    const normal = first.normalMatrix.clone().getNormalMatrix(part.matrix).elements;
    part.start = cursor;
    for (const id of part.index) {
      if (!remap[id]) {
        const a = 3 * id, b = 3 * size;
        let x = points[a], y = points[a + 1], z = points[a + 2];
        pos[b] = transform[0]*x + transform[4]*y + transform[8]*z + transform[12];
        pos[b+1] = transform[1]*x + transform[5]*y + transform[9]*z + transform[13];
        pos[b+2] = transform[2]*x + transform[6]*y + transform[10]*z + transform[14];
        x = vectors[a]; y = vectors[a+1]; z = vectors[a+2];
        normals[b] = normal[0]*x + normal[3]*y + normal[6]*z;
        normals[b+1] = normal[1]*x + normal[4]*y + normal[7]*z;
        normals[b+2] = normal[2]*x + normal[5]*y + normal[8]*z;
        if (uv) {
          uv[2*size] = fields.uv.array[2*id];
          uv[2*size+1] = fields.uv.array[2*id+1];
        }
        if (colors) for (let k = 0; k < channels; k++) colors[size*channels+k] = fields.color.array[id*channels+k];
        remap[id] = ++size;
      }
      all[cursor++] = remap[id] - 1;
    }
    part.end = cursor;
    part.paint = first.material;
  }
  const shape = new three.BufferGeometry();
  const attribute = (name, values, count) => shape.setAttribute(name, new three.BufferAttribute(values.subarray(0, size*count), count));
  attribute("position", pos, 3);
  attribute("normal", normals, 3);
  if (uv) attribute("uv", uv, 2);
  if (colors) attribute("color", colors, channels);
  shape.setIndex(new three.BufferAttribute(all.slice(), 1).setUsage(three.DynamicDrawUsage ?? first.geometry.index.usage));
  shape.computeBoundingSphere();
  const mesh = new three.Mesh(shape, first.material);
  mesh.castShadow = first.castShadow;
  mesh.receiveShadow = first.receiveShadow;
  mesh.renderOrder = first.renderOrder;
  mesh.matrixAutoUpdate = false;
  mesh.raycast = () => {};
  return {mesh, members, all, base: first.material};
}

// Put meshes sharing a cutting plane into the same draw, using the existing
// world-space vertices. An uncut cell still needs just one material and draw.
function updateCell({mesh, members, all, base}) {
  const shape = mesh.geometry, target = shape.index.array, buckets = new Map();
  for (const part of members) {
    if (!part.paint) continue;
    let bucket = buckets.get(part.paint);
    if (!bucket) { bucket = {count: 0, next: 0}; buckets.set(part.paint, bucket); }
    bucket.count += part.end - part.start;
  }
  shape.clearGroups();
  let count = 0, index = 0;
  for (const bucket of buckets.values()) {
    bucket.next = count;
    if (buckets.size > 1) shape.addGroup(count, bucket.count, index++);
    count += bucket.count;
  }
  mesh.visible = count > 0;
  shape.setDrawRange(0, count);
  if (!count) { mesh.material = base; return; }
  mesh.material = buckets.size === 1 ? buckets.keys().next().value : [...buckets.keys()];
  for (const part of members) {
    if (!part.paint) continue;
    const bucket = buckets.get(part.paint);
    target.set(all.subarray(part.start, part.end), bucket.next);
    bucket.next += part.end - part.start;
  }
  shape.index.clearUpdateRanges();
  shape.index.addUpdateRange(0, count);
  shape.index.needsUpdate = true;
}

function visible(source) {
  for (let object = source; object; object = object.parent) if (!object.visible) return false;
  return true;
}

function elevatedView(wide, camera) {
  return camera.position.y > (wide ? 84 : 100);
}

// At the standard 36-degree overview pitch these distances match the old
// elevation thresholds. Rotating around a target should not change its detail.
export function distantCampusOrbit(wide, distance) {
  return distance > (wide ? 130 : 160);
}

export function createCampusSurvey(three, scene, invalidate, isDistantView = elevatedView) {
  const group = new three.Group(), cells = [], muted = [];
  group.name = "厂区远景";
  group.visible = false;
  let started = false, disposed = false, completed = false, timer = 0, wide = false;
  function prepare(root) {
    if (started || disposed || !root) return;
    started = true;
    indexRequest ??= readIndices();
    indexRequest.then(indices => {
      if (disposed) return;
      const pending = collect(root, indices);
      let next = 0;
      function build() {
        if (disposed) return;
        const until = performance.now() + 4;
        do {
          const entry = pending[next++];
          if (entry) {
            const cell = buildCell(three, entry);
            group.add(cell.mesh); cells.push(cell);
          }
        } while (next < pending.length && performance.now() < until);
        if (next < pending.length) timer = setTimeout(build, 8);
        else {
          completed = true;
          scene.add(group);
          invalidate();
        }
      }
      timer = setTimeout(build, 0);
    }).catch(error => {
      if (!disposed) console.warn("厂区远景读取失败", error);
    });
  }
  function render(root, camera, allowed, draw, growthSource) {
    if (!root) return draw();
    if (!started && allowed) prepare(root);
    // Hysteresis keeps the representation stable during orbit damping and zoom.
    // At the rail yards the camera is low but the original plant is over a kilometre away.
    const farFromCore = camera.position.lengthSq() > (wide ? 540 : 610) ** 2;
    const next = allowed && completed && (farFromCore || isDistantView(wide, camera));
    if (next !== wide) { wide = next; invalidate(); }
    if (!wide) return draw();
    root.updateWorldMatrix(true, true);
    group.visible = true;
    try {
      for (const cell of cells) {
        const {mesh, members, base} = cell;
        let changed = false;
        for (const part of members) {
          const node = part.source, paint = node.material;
          const represented = node.visible && node.layers.mask === 1 && node.geometry === part.shape &&
            (paint === base || growthSource?.(paint) === base) && node.castShadow === mesh.castShadow &&
            node.receiveShadow === mesh.receiveShadow && node.renderOrder === mesh.renderOrder &&
            node.matrixWorld.equals(part.matrix) && visible(node.parent);
          const nextPaint = represented ? paint : null;
          if (nextPaint !== part.paint) { changed = true; part.paint = nextPaint; }
          if (represented) { muted.push(node); node.layers.mask = 0; }
        }
        if (changed) updateCell(cell);
      }
      return draw();
    } finally {
      for (const node of muted) node.layers.mask = 1;
      muted.length = 0;
      group.visible = false;
    }
  }
  function dispose() {
    disposed = true;
    clearTimeout(timer);
    group.removeFromParent();
    for (const {mesh} of cells) mesh.geometry.dispose();
    cells.length = 0;
  }
  return {object: group, prepare, render, dispose};
}


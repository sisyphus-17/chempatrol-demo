
const candidateName = /^(?:Pump_drive_slate(?:_\d+)?|SW-ROOF-\w+_housing(?:_\d+)?)$/;
const callbacks = ["onBeforeRender", "onAfterRender", "onBeforeShadow", "onAfterShadow"];

function ordinaryMesh(mesh, material, canInstance) {
  return mesh.type === "Mesh" && !mesh.morphTargetInfluences &&
    !mesh.customDepthMaterial && !mesh.customDistanceMaterial &&
    !callbacks.some(name => Object.hasOwn(mesh, name)) &&
    !material.transparent && !material.alphaHash && !material.alphaToCoverage &&
    !material.transmission && !material.stencilWrite &&
    material.depthTest && material.depthWrite && !material.polygonOffset &&
    !material.clippingPlanes?.length &&
    (canInstance(material) || (!Object.hasOwn(material, "onBeforeCompile") &&
      !Object.hasOwn(material, "customProgramCacheKey"))) &&
    !Object.hasOwn(material, "onBeforeRender");
}

export function canBatchCampusMesh(source, canInstance) {
  const material = source.material;
  return candidateName.test(source.name) && source.isMesh && material?.isMeshStandardMaterial &&
    ordinaryMesh(source, material, canInstance) && source.renderOrder === 0 &&
    source.frustumCulled && instanceTransform(source.matrixWorld);
}

function instanceTransform(matrix) {
  // Three.js can transform normals for rotation and scale, but not for shear
  // or negative-handed instance matrices.
  const m = matrix.elements;
  const x = Math.hypot(m[0], m[1], m[2]);
  const y = Math.hypot(m[4], m[5], m[6]);
  const z = Math.hypot(m[8], m[9], m[10]);
  const dotXY = m[0] * m[4] + m[1] * m[5] + m[2] * m[6];
  const dotXZ = m[0] * m[8] + m[1] * m[9] + m[2] * m[10];
  const dotYZ = m[4] * m[8] + m[5] * m[9] + m[6] * m[10];
  return matrix.determinant() > 0 &&
    Math.abs(dotXY) < x * y * 1e-8 &&
    Math.abs(dotXZ) < x * z * 1e-8 &&
    Math.abs(dotYZ) < y * z * 1e-8;
}

function inScene(source, scene) {
  for (let object = source; object; object = object.parent) {
    if (!object.visible || (object.isGroup && object.renderOrder !== 0)) return false;
    if (object === scene) return true;
  }
  return false;
}

export function createCampusInstances(three, scene, root, canInstance = () => false) {
  const groups = new Map();
  const batches = [];
  const masked = [];
  const projection = new three.Matrix4();
  const identity = new three.Matrix4();
  const frustum = new three.Frustum();
  root.updateWorldMatrix(true, true);

  root.traverse(source => {
    if (!canBatchCampusMesh(source, canInstance)) return;
    const {geometry, material, matrixWorld, castShadow, receiveShadow} = source;
    const key = [geometry.id, material.id, castShadow, receiveShadow].join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({source, matrix: matrixWorld.clone()});
  });

  for (const members of groups.values()) {
    if (members.length < 3) continue;
    const {geometry, material, castShadow, receiveShadow} = members[0].source;
    const mesh = new three.InstancedMesh(geometry, material, members.length);
    mesh.name = "Campus static instances";
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => {};
    mesh.instanceMatrix.setUsage(three.DynamicDrawUsage);
    scene.add(mesh);
    batches.push({mesh, members, active: [], uploaded: []});
  }

  function render(camera, draw) {
    if (!batches.length || camera.isArrayCamera || !(camera.layers.mask & 1)) return draw();
    const previous = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      previous.apply(this, args);
      if (!scene.matrixWorld.equals(identity)) return;
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
      for (const {mesh, members, active, uploaded} of batches) {
        active.length = 0;
        for (const member of members) {
          const {source, matrix} = member;
          if (source.layers.mask === 1 && source.frustumCulled && source.renderOrder === 0 &&
              source.geometry === mesh.geometry && source.material === mesh.material &&
              source.castShadow === mesh.castShadow && source.receiveShadow === mesh.receiveShadow &&
              source.matrixWorld.equals(matrix) && ordinaryMesh(source, mesh.material, canInstance) &&
              inScene(source, scene) && frustum.intersectsObject(source)) {
            active.push(member);
          }
        }
        if (active.length < 3) continue;
        if (active.length !== uploaded.length || active.some((member, i) => member !== uploaded[i])) {
          uploaded.length = 0;
          for (const [index, member] of active.entries()) {
            mesh.setMatrixAt(index, member.matrix);
            uploaded.push(member);
          }
          mesh.instanceMatrix.needsUpdate = true;
        }
        mesh.count = active.length;
        mesh.visible = true;
        // Keep the source graph, IDs and picking intact outside this draw.
        for (const {source} of active) {
          masked.push(source);
          source.layers.mask = 0;
        }
      }
    };
    try {
      return draw();
    } finally {
      for (const source of masked) source.layers.mask = 1;
      masked.length = 0;
      for (const {mesh} of batches) mesh.visible = false;
      scene.onBeforeRender = previous;
    }
  }

  function dispose() {
    for (const {mesh} of batches) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    batches.length = 0;
  }
  return {render, dispose};
}


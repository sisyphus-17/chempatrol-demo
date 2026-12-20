// Prepare one representative for each material and vertex layout. Geometry
// stays in the live model. None of these representatives submits a draw.
export function createGrowthPrograms(three, renderer, scene, camera, cutMaterial, withLighting = run => run()) {
  const samples = [], layouts = new Map();
  let pending = [], cursor = 0, preparing = false, disposed = false;

  function add(mesh, group, time = 0) {
    if (!mesh.geometry || !mesh.material) return;
    const {attributes, morphAttributes} = mesh.geometry;
    const shape = [!!mesh.isInstancedMesh, !!mesh.instanceColor, !!mesh.isSkinnedMesh,
      !!attributes.tangent, attributes.color?.itemSize || 0, Object.keys(morphAttributes).join(','),
      !!mesh.isLine, !!mesh.isPoints, !!group].join('/');
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      let known = layouts.get(material);
      if (!known) { known = new Map(); layouts.set(material, known); }
      const existing = known.get(shape);
      if (existing) { existing.time = Math.min(existing.time, time); continue; }
      const sample = {mesh, material, group, time};
      known.set(shape, sample);
      samples.push(sample);
    }
  }
  function refresh() {
    pending = samples.filter(s => s.hook !== s.material.onBeforeCompile || s.probe !== s.material.envMap ||
      s.environment !== scene.environment || s.tone !== renderer.toneMapping).sort((a,b) => a.time-b.time);
    cursor = 0;
  }
  function submit(count, until = Infinity) {
    if (disposed || cursor >= pending.length) return;
    const batch = new three.Group(), end = Math.min(cursor + count, pending.length);
    while (cursor < end && pending[cursor].time <= until) {
      const sample = pending[cursor++], {mesh, material, group} = sample;
      sample.hook = material.onBeforeCompile;
      sample.probe = material.envMap;
      sample.environment = scene.environment;
      sample.tone = renderer.toneMapping;
      const proxy = Object.create(mesh);
      proxy.children = [];
      proxy.material = group ? cutMaterial(material, group) : material;
      batch.children.push(proxy);
    }
    if (batch.children.length) return renderer.compileAsync(batch, camera, scene);
  }
  async function prepareArrival(time) {
    // Warm the currently visible surroundings first. The scene keeps drawing
    // with its existing terrain until these programs have linked.
    withLighting(refresh);
    preparing = true;
    try {
      while (!disposed && cursor < pending.length && pending[cursor].time <= time) {
        await withLighting(() => submit(2, time));
        if (cursor < pending.length && pending[cursor].time <= time) {
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
    } finally { preparing = false; }
  }
  return {
    add, refresh, prepareArrival,
    async prepareOpening(firstOverview, warmBuffers = true) {
      withLighting(refresh);
      if (firstOverview) {
        // Let the loading panel paint and accept input between driver submissions.
        const linking = [];
        let error;
        while (!disposed && cursor < pending.length) {
          const batch = withLighting(() => submit(48));
          if (batch) linking.push(batch.catch(reason => { error ??= reason; }));
          if (cursor < pending.length) await new Promise(resolve => setTimeout(resolve, 0));
        }
        await Promise.all(linking);
        if (error) throw error;
      } else {
        const linking = [];
        while (!disposed && cursor < pending.length && pending[cursor].time <= .45) {
          const batch = withLighting(() => submit(24, .45));
          if (batch) linking.push(batch.catch(() => {}));
          if (cursor < pending.length && pending[cursor].time <= .45) await new Promise(resolve => setTimeout(resolve, 0));
        }
        await Promise.all(linking);
      }
      if (!firstOverview || !warmBuffers || disposed) return;
      // Submitting shaders does not upload the actual model's geometry buffers or VAOs.
      // Touch those once in the existing loading phase, using the same onscreen programs.
      withLighting(() => {
        const rect = renderer.getScissor(new three.Vector4()), clipped = renderer.getScissorTest();
        const shadows = renderer.shadowMap, automatic = shadows.autoUpdate, pendingShadow = shadows.needsUpdate;
        try {
          renderer.setScissor(0,0,1,1);
          renderer.setScissorTest(true);
          shadows.autoUpdate = shadows.needsUpdate = false;
          renderer.render(scene, camera);
        } finally {
          renderer.setScissor(rect);
          renderer.setScissorTest(clipped);
          shadows.autoUpdate = automatic;
          shadows.needsUpdate = pendingShadow;
        }
      });
    },
    step(progress) {
      if (preparing || cursor >= pending.length) return;
      const untilUse = pending[cursor].time - progress;
      // Limit to one shader submission per frame so mid-animation frames never stall.
      if (untilUse <= .35) submit(1);
    },
    dispose() { disposed = true; pending = []; samples.length = 0; layouts.clear(); }
  };
}

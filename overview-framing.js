// The dashboard camera looks in over the main gate, with the tank farm on the right.
const bearing = 8 * Math.PI / 180;
const elevation = 36 * Math.PI / 180;

export function dashboardOverviewPose(viewport, camera, metadata) {
  const bounds = viewport.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;

  const panel = viewport.parentElement;
  function overlay(selector) {
    const box = panel.querySelector(selector)?.getBoundingClientRect();
    return box?.width && box.height ? box : null;
  }
  const gap = Math.max(10, Math.min(17, bounds.width * .018));
  const rightEdge = (overlay(".scene-tools")?.left ?? bounds.right) - bounds.left - gap / 2;
  const heading = overlay("#scene-description") ?? overlay("#scene-title");
  // On narrow desktop cards the rear tower label shares the title's column.
  const labelRoom = Math.max(0, Math.min(80, 642 - bounds.width));
  const topEdge = (heading?.bottom ?? bounds.top) - bounds.top + 3 + labelRoom;
  const bottomEdge = (overlay(".scene-bottom")?.top ?? bounds.bottom) - bounds.top - gap * .75;
  if (rightEdge <= gap || bottomEdge <= topEdge) return null;

  // The four screen edges have different perspective slopes because the controls are asymmetric.
  const focal = bounds.height / (2 * Math.tan(camera.fov * Math.PI / 360));
  const left = (gap - bounds.width / 2) / focal;
  const right = (rightEdge - bounds.width / 2) / focal;
  const top = (bounds.height / 2 - topEdge) / focal;
  const bottom = (bounds.height / 2 - bottomEdge) / focal;
  const back = camera.position.clone().set(
    Math.sin(bearing) * Math.cos(elevation), Math.sin(elevation), Math.cos(bearing) * Math.cos(elevation)
  );
  const across = camera.up.clone().cross(back).normalize();
  const up = back.clone().cross(across);
  const point = back.clone();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  function includeFootprint(cx, cz, width, depth, height) {
    for (const x of [cx - width / 2, cx + width / 2]) {
      for (const z of [cz - depth / 2, cz + depth / 2]) {
        point.set(x, height, z);
        const horizontal = point.dot(across), vertical = point.dot(up), distance = point.dot(back);
        minX = Math.min(minX, horizontal + left * distance);
        maxX = Math.max(maxX, horizontal + right * distance);
        minY = Math.min(minY, vertical + bottom * distance);
        maxY = Math.max(maxY, vertical + top * distance);
      }
    }
  }
  includeFootprint(0, 0, ...metadata.site_dimensions_m, 0);
  for (const {center, size, top_m} of metadata.equipment_layout)
    includeFootprint(center[0], -center[1], size[0], size[1], top_m);
  for (const {center, size} of metadata.buildings)
    includeFootprint(center[0], -center[1], size[0], size[1], size[2]);

  const distance = Math.max((maxX - minX) / (right - left), (maxY - minY) / (top - bottom));
  const center = across.multiplyScalar((minX + maxX - (left + right) * distance) / 2)
    .addScaledVector(up, (minY + maxY - (bottom + top) * distance) / 2);
  const position = center.clone().addScaledVector(back, distance);
  // Orbit around the plant at building height, keeping the fitted line of sight.
  const target = center.addScaledVector(back, (7 - center.y) / back.y);
  return {position, target};
}

export function updateOverviewDepth(camera, distance) {
  // An overview hundreds of metres away needs more depth precision than a close equipment view.
  // Preserve nearby geometry when the operator brings the camera down to plant level.
  const near = Math.max(.25, Math.min(30, distance / 36, Math.max(.25, camera.position.y * .18)));
  if (Math.abs(near - camera.near) > near * .01) {
    camera.near = near;
    camera.updateProjectionMatrix();
  }
}

export function overviewPixelRatio(width, height, deviceRatio) {
  // Sample subpixel handrails and pipework more densely on desktop cards with a bounded fill cost.
  const native = Math.min(deviceRatio, 1.6);
  const sampleRatio = Math.min(1.5, Math.sqrt(1100000 / Math.max(1, width * height)));
  return Math.max(native, sampleRatio);
}

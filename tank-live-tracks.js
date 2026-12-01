const GRID = 6;
const WHOLE_FRAME = [0, 0, 1, 1];

export function reviewRegion([x, y, width, height], padding = 0.18) {
  const left = Math.max(0, x - width * padding);
  const top = Math.max(0, y - height * padding);
  return [left, top, Math.min(1, x + width * (1 + padding)) - left,
    Math.min(1, y + height * (1 + padding)) - top];
}

export function signature(frame, [x, y, width, height] = WHOLE_FRAME) {
  const pixels = new Uint8Array(GRID * GRID * 3);
  let offset = 0;
  for (let row = 0; row < GRID; row++) {
    const py = Math.min(frame.height - 1, Math.floor((y + height * (row + 0.5) / GRID) * frame.height));
    for (let column = 0; column < GRID; column++) {
      const px = Math.min(frame.width - 1, Math.floor((x + width * (column + 0.5) / GRID) * frame.width));
      const i = (py * frame.width + px) * 4;
      pixels[offset++] = frame.data[i];
      pixels[offset++] = frame.data[i + 1];
      pixels[offset++] = frame.data[i + 2];
    }
  }
  return pixels;
}

export function similar(first, second, threshold = 20) {
  let difference = 0;
  for (let i = 0; i < first.length; i++) difference += Math.abs(first[i] - second[i]);
  return difference <= threshold * first.length;
}

function overlap([x, y, width, height], [otherX, otherY, otherWidth, otherHeight]) {
  const sharedWidth = Math.max(0, Math.min(x + width, otherX + otherWidth) - Math.max(x, otherX));
  const sharedHeight = Math.max(0, Math.min(y + height, otherY + otherHeight) - Math.max(y, otherY));
  const shared = sharedWidth * sharedHeight;
  return shared / (width * height + otherWidth * otherHeight - shared);
}

export function updateTracks(previous, detections, frame, scene, sampledAt) {
  const available = new Set(previous);
  return detections.filter(({ box }) => box[2] > 0 && box[3] > 0 && box[0] < 1 && box[1] < 1)
    .map(detection => {
      const region = reviewRegion(detection.box);
      const appearance = signature(frame, region);
      let track;
      let best = 0.5;
      for (const candidate of available) {
        if (candidate.detection.class !== detection.class || !similar(scene, candidate.scene, 24)) continue;
        const score = overlap(detection.box, candidate.detection.box);
        if (score <= best || !similar(appearance, candidate.appearance)) continue;
        track = candidate;
        best = score;
      }
      available.delete(track);
      return { detection, region, appearance, scene, sampledAt, subject: track?.subject || { reviews: [] } };
    });
}

export function regionIsCurrent(reference, frame, scene) {
  return similar(scene, reference.scene, 24) && similar(signature(frame, reference.region), reference.appearance);
}

export function reviewIsCurrent(review, track, frame, scene) {
  return overlap(review.region, track.region) >= 0.5 && regionIsCurrent(review, frame, scene);
}

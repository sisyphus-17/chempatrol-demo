/**
 * Bounded metadata-only stabilization of current-frame USB camera detections.
 *
 * Faithful port of the desktop Java CameraBoxStabilizer: a first-frame candidate is
 * not shown until it is confirmed by a consecutive capture, matched tracks keep a
 * persistent numeric id, and geometry is smoothed with a dead zone so tiny model
 * wiggles do not make the on-screen boxes jitter. It never predicts missing boxes and
 * never averages scores; returns only detections belonging to this frame.
 */

const MAX_DETECTIONS = 40;
const MAX_TRACKS = 80;
const RETENTION_MS = 350;
const DEAD_ZONE = 0.003;
const UNMATCHED = 1000;
const INELIGIBLE = 1_000_000;

/** Accepts both the frame wire shape ({label, score, pixels, box:[x,y,w,h]}) and a flat shape. */
export function normalizeBox(candidate) {
  if (!candidate || typeof candidate.label !== 'string' || !candidate.label) return null;
  let x, y, width, height;
  if (Array.isArray(candidate.box) && candidate.box.length === 4) {
    [x, y, width, height] = candidate.box;
  } else {
    ({ x, y, width, height } = candidate);
  }
  const score = candidate.score, pixels = candidate.pixels;
  if (![x, y, width, height, score, pixels].every((value) => typeof value === 'number' && Number.isFinite(value))) return null;
  if (width <= 0 || height <= 0) return null;
  const left = Math.max(0, x), top = Math.max(0, y);
  const right = Math.min(1, x + width), bottom = Math.min(1, y + height);
  if (right <= left || bottom <= top) return null;
  return { label: candidate.label, x: left, y: top, width: right - left, height: bottom - top, score, pixels };
}

function boxOrder(a, b) {
  if (a.label !== b.label) return a.label < b.label ? -1 : 1;
  for (const key of ['x', 'y', 'width', 'height', 'score', 'pixels']) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  return 0;
}

function boundedDetections(detections, maxDetections) {
  const normalized = [];
  for (const candidate of Array.isArray(detections) ? detections : []) {
    const box = normalizeBox(candidate);
    if (box) normalized.push(box);
  }
  normalized.sort(boxOrder);
  return normalized.slice(0, maxDetections);
}

function spatialCost(old, current) {
  if (old.label !== current.label) return INELIGIBLE;
  const widthRatio = Math.max(old.width / current.width, current.width / old.width);
  const heightRatio = Math.max(old.height / current.height, current.height / old.height);
  if (widthRatio > 4 || heightRatio > 4) return INELIGIBLE;
  const distance = Math.hypot(old.x + old.width / 2 - current.x - current.width / 2,
    old.y + old.height / 2 - current.y - current.height / 2);
  const gate = Math.min(0.35, Math.max(0.20, Math.hypot(old.width, old.height)));
  const overlapWidth = Math.max(0, Math.min(old.x + old.width, current.x + current.width) - Math.max(old.x, current.x));
  const overlapHeight = Math.max(0, Math.min(old.y + old.height, current.y + current.height) - Math.max(old.y, current.y));
  const intersection = overlapWidth * overlapHeight;
  const union = old.width * old.height + current.width * current.height - intersection;
  const iou = union > 0 ? intersection / union : 0;
  if (distance > gate + 1e-12 && iou < 0.05) return INELIGIBLE;
  return distance / gate + 0.75 * (1 - iou) + 0.15 * (Math.log(widthRatio) + Math.log(heightRatio));
}

/** Rectangular Hungarian assignment: maximize valid matches before minimizing spatial cost. */
function associate(detections, previous) {
  const rows = detections.length, realColumns = previous.length, columns = realColumns + rows;
  const result = new Array(rows).fill(-1);
  if (rows === 0 || realColumns === 0) return result;
  const cost = Array.from({ length: rows }, (_, i) => {
    const line = new Array(columns);
    for (let j = 0; j < realColumns; j++) line[j] = spatialCost(previous[j].raw, detections[i]);
    for (let j = realColumns; j < columns; j++) line[j] = UNMATCHED;
    return line;
  });
  const rowPotential = new Array(rows + 1).fill(0), columnPotential = new Array(columns + 1).fill(0);
  const owner = new Array(columns + 1).fill(0), way = new Array(columns + 1).fill(0);
  for (let row = 1; row <= rows; row++) {
    owner[0] = row;
    let column = 0;
    const minimum = new Array(columns + 1).fill(Infinity);
    const used = new Array(columns + 1).fill(false);
    do {
      used[column] = true;
      const currentRow = owner[column];
      let nextColumn = 0, delta = Infinity;
      for (let j = 1; j <= columns; j++) {
        if (used[j]) continue;
        const reduced = cost[currentRow - 1][j - 1] - rowPotential[currentRow] - columnPotential[j];
        if (reduced < minimum[j]) { minimum[j] = reduced; way[j] = column; }
        if (minimum[j] < delta) { delta = minimum[j]; nextColumn = j; }
      }
      for (let j = 0; j <= columns; j++) {
        if (used[j]) { rowPotential[owner[j]] += delta; columnPotential[j] -= delta; }
        else minimum[j] -= delta;
      }
      column = nextColumn;
    } while (owner[column] !== 0);
    do {
      const next = way[column];
      owner[column] = owner[next];
      column = next;
    } while (column !== 0);
  }
  for (let j = 1; j <= realColumns; j++) {
    if (owner[j] > 0 && cost[owner[j] - 1][j - 1] < UNMATCHED) result[owner[j] - 1] = j - 1;
  }
  return result;
}

function smooth(old, current) {
  const delta = Math.max(Math.max(Math.abs(old.x - current.x), Math.abs(old.y - current.y)),
    Math.max(Math.abs(old.width - current.width), Math.abs(old.height - current.height)));
  const alpha = delta <= DEAD_ZONE ? 0 : delta >= 0.08 ? 0.90 : delta >= 0.025 ? 0.65 : 0.30;
  const x = old.x + alpha * (current.x - old.x);
  const y = old.y + alpha * (current.y - old.y);
  const width = Math.min(1 - x, old.width + alpha * (current.width - old.width));
  const height = Math.min(1 - y, old.height + alpha * (current.height - old.height));
  if (width <= 0 || height <= 0) return { ...current };
  return { label: current.label, score: current.score, pixels: current.pixels, x, y, width, height };
}

class Track {
  constructor(id, sequence, seenMs, raw) {
    this.id = id;
    this.sequence = sequence;
    this.seenMs = seenMs;
    this.raw = raw;
    this.smoothed = { ...raw };
    this.consecutive = 1;
    this.confirmed = raw.label === 'GAS_PLUME_SIMULATED';
  }
  accept(nextSequence, capturedMs, current) {
    this.consecutive = nextSequence === this.sequence + 1 ? Math.min(2, this.consecutive + 1) : 1;
    this.confirmed = this.confirmed || this.consecutive >= 2;
    this.smoothed = smooth(this.smoothed, current);
    this.raw = current;
    this.seenMs = capturedMs;
    this.sequence = nextSequence;
  }
}

export class CameraBoxStabilizer {
  constructor(options = {}) {
    this.maxDetections = options.maxDetections ?? MAX_DETECTIONS;
    this.maxTracks = options.maxTracks ?? MAX_TRACKS;
    this.retentionMs = options.retentionMs ?? RETENTION_MS;
    this.reset();
  }

  reset() {
    this.tracks = [];
    this.nextId = 1;
    this.lastSequence = 0;
    this.lastCapturedAt = null;
    this.lastOutput = [];
  }

  /** Returns [{id, box:{label,score,pixels,x,y,width,height}}] for this frame, sorted by persistent id. */
  update(sequence, capturedAtMs, detections) {
    if (!Number.isFinite(capturedAtMs)) { this.reset(); return []; }
    if (this.lastCapturedAt !== null && (capturedAtMs < this.lastCapturedAt || sequence < this.lastSequence)) this.reset();
    if (this.lastCapturedAt !== null && sequence === this.lastSequence) return this.copyOutput();
    this.tracks = this.tracks.filter((track) => capturedAtMs - track.seenMs <= this.retentionMs);
    const current = boundedDetections(detections, this.maxDetections);
    const previous = this.tracks.slice();
    const matches = associate(current, previous);
    const reserved = new Set(matches.filter((match) => match >= 0).map((match) => previous[match]));
    const output = [];
    for (let index = 0; index < current.length; index++) {
      const raw = current[index];
      let track;
      if (matches[index] >= 0) {
        track = previous[matches[index]];
        track.accept(sequence, capturedAtMs, raw);
      } else {
        this.makeRoom(reserved);
        track = new Track(this.nextId++, sequence, capturedAtMs, raw);
        this.tracks.push(track);
        reserved.add(track);
      }
      if (track.confirmed) output.push({ id: track.id, box: { ...track.smoothed } });
    }
    output.sort((a, b) => a.id - b.id);
    this.lastSequence = sequence;
    this.lastCapturedAt = capturedAtMs;
    this.lastOutput = output;
    return this.copyOutput();
  }

  makeRoom(reserved) {
    if (this.tracks.length < this.maxTracks) return;
    let oldest = null;
    for (const track of this.tracks) {
      if (reserved.has(track)) continue;
      if (oldest === null || track.seenMs < oldest.seenMs || (track.seenMs === oldest.seenMs && track.id < oldest.id)) oldest = track;
    }
    if (oldest === null) throw new Error('No inactive camera track available');
    this.tracks.splice(this.tracks.indexOf(oldest), 1);
  }

  copyOutput() {
    return this.lastOutput.map((item) => ({ id: item.id, box: { ...item.box } }));
  }
}

/**
 * Gas plume visual simulation — pure ES module port of the desktop Java
 * com.smartfactory.ui.GasSimulation class
 * (work/window-fit-20261102/desktop-java/src/main/java/com/smartfactory/ui/GasSimulation.java).
 *
 * Deterministic visual simulation of a warm/lighter plume rising in a mild crosswind.
 * Semi-Lagrangian scalar transport and diffusion borrow the stable-fluids idea; this is
 * not a CFD solver, calibrated concentration, gas detection, or a rule for all gases.
 * Camera pixels and model inference are deliberately absent from this module.
 *
 * The module is pure logic: no DOM, no network, no third-party imports, no randomness.
 * Identical call sequences always produce identical samples, so the live page can be
 * unit-tested in Node. A plume, its alpha texture and its box are only a scene
 * simulation, never a measurement or an alarm.
 *
 * Port notes (kept faithful to Java):
 * - 128x72 row-major grid; alpha values 0..150 with values below 6 zeroed.
 * - `step(dt)` splits into substeps of at most 0.025 s (at most ten per call).
 * - Velocity field is the curl of two separable stream functions (no trig inside the
 *   per-cell transport loop); there is no random term.
 * - Midpoint semi-Lagrangian backtrace with bilinear sampling, then explicit diffusion
 *   (`DIFFUSION_X`, `DIFFUSION_Y`), exponential fade (`FADE`), and Gaussian injection.
 * - Storage arrays are Float32 (Java `float[]`), so intermediate values round exactly
 *   where the Java arrays round.
 * - A box is published only from the actual visible alpha mask and requires >= 8 pixels;
 *   coordinates are normalized 0..1 and the box is tight to the mask.
 */

const WIDTH = 128;
const HEIGHT = 72;
const CELLS = WIDTH * HEIGHT;

/** Largest integration substep in seconds (Java MAX_SUBSTEP). */
const MAX_SUBSTEP = 0.025;
/** Exponential fade per second (Java FADE). */
const FADE = 0.36;
/** Explicit diffusion coefficients in cells^2/s (Java DIFFUSION_X / DIFFUSION_Y). */
const DIFFUSION_X = 3.2;
const DIFFUSION_Y = 2.1;
/** Java: `private static final float MAX_DENSITY = 150f / 255f;` — round like a float. */
const MAX_DENSITY = Math.fround(150 / 255);
/** Alpha below this value is treated as invisible and zeroed (Java VISIBLE_ALPHA). */
const VISIBLE_ALPHA = 6;
/** A visible mask needs at least this many cells before a box is published. */
const MIN_BOX_PIXELS = 8;
/** Largest alpha any cell may show (Java clamps to 150 / 255). */
const MAX_VISIBLE_ALPHA = 150;
const TAU = Math.PI * 2;
const DEFAULT_SOURCE_X = 0.5;
const DEFAULT_SOURCE_Y = 0.82;
const SOURCE_MIN = 0.05;
const SOURCE_MAX = 0.95;

/**
 * Bilinear sample of a scalar field. Zero outside the image lets the plume leave the
 * frame naturally. Mirrors Java `GasSimulation.sample` including float rounding of the
 * returned value.
 *
 * @param {Float32Array} field row-major field of WIDTH * HEIGHT cells
 * @param {number} x grid coordinate in cells
 * @param {number} y grid coordinate in cells
 * @returns {number}
 */
function sampleField(field, x, y) {
  if (x < 0 || y < 0 || x > WIDTH - 1 || y > HEIGHT - 1) return 0;
  const ix = Math.trunc(x);
  const iy = Math.trunc(y);
  const jx = Math.min(ix + 1, WIDTH - 1);
  const jy = Math.min(iy + 1, HEIGHT - 1);
  const fx = x - ix;
  const fy = y - iy;
  const upper = field[iy * WIDTH + ix] * (1 - fx) + field[iy * WIDTH + jx] * fx;
  const lower = field[jy * WIDTH + ix] * (1 - fx) + field[jy * WIDTH + jx] * fx;
  return Math.fround(upper * (1 - fy) + lower * fy);
}

/**
 * Deterministic gas-plume density simulation for the browser.
 *
 * The instance is stateful; every `step` call advances the flow clock and returns an
 * immutable-style snapshot whose `alpha` array is a fresh copy. There is no random
 * source, camera input or network access.
 */
export class GasPlumeSimulation {
  #density = new Float32Array(CELLS);
  #next = new Float32Array(CELLS);
  #transported = new Float32Array(CELLS);
  #injection = new Float32Array(CELLS);
  #velocityX = new Float32Array(CELLS);
  #velocityY = new Float32Array(CELLS);
  // Separable stream functions avoid thousands of trigonometric calls per substep.
  #sinX1 = new Float64Array(WIDTH);
  #cosX1 = new Float64Array(WIDTH);
  #sinX2 = new Float64Array(WIDTH);
  #cosX2 = new Float64Array(WIDTH);
  #sinY1 = new Float64Array(HEIGHT);
  #cosY1 = new Float64Array(HEIGHT);
  #sinY2 = new Float64Array(HEIGHT);
  #cosY2 = new Float64Array(HEIGHT);
  #sourceX = DEFAULT_SOURCE_X;
  #sourceY = DEFAULT_SOURCE_Y;
  #time = 0;
  #emitting = true;

  constructor() {
    this.#updateInjection();
  }

  /**
   * Changes only the release; density already in the air keeps moving and fading.
   * @param {boolean} emitting
   */
  setEmitting(emitting) {
    this.#emitting = Boolean(emitting);
  }

  /**
   * Relocation starts a fresh field and flow clock at the normalized image position.
   * An unchanged position is a no-op (matches Java), so it never erases an ongoing
   * release; call {@link GasPlumeSimulation#reset} to deliberately clear the field.
   *
   * @param {number} x normalized source x in [0.05, 0.95]
   * @param {number} y normalized source y in [0.05, 0.95]
   * @throws {RangeError} when the position is not finite or outside [0.05, 0.95]
   */
  setSource(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)
      || x < SOURCE_MIN || x > SOURCE_MAX || y < SOURCE_MIN || y > SOURCE_MAX) {
      throw new RangeError('Source must be finite and inside [.05,.95]');
    }
    if (this.#sourceX === x && this.#sourceY === y) return;
    this.#sourceX = x;
    this.#sourceY = y;
    this.#time = 0;
    this.#density.fill(0);
    this.#next.fill(0);
    this.#transported.fill(0);
    this.#updateInjection();
  }

  /**
   * Clears the field and restarts the flow clock while keeping the current source and
   * the current emitting flag. (The desktop Java class has no reset; relocation is the
   * closest existing behavior.)
   */
  reset() {
    this.#time = 0;
    this.#density.fill(0);
    this.#next.fill(0);
    this.#transported.fill(0);
    this.#updateInjection();
  }

  /**
   * Advances the simulation by `dtSeconds` (clamped by the caller) and returns a sample.
   *
   * @param {number} dtSeconds seconds since the previous step, finite and in [0, 0.25]
   * @returns {{width:number,height:number,alpha:Uint8Array,
   *   box:(null|{x:number,y:number,w:number,h:number,score:number,pixels:number,label:string}),
   *   sourceX:number,sourceY:number,emitting:boolean,visibility:number}}
   *   `alpha` is a fresh 9216-byte row-major texture (0 or 6..150, fully transparent
   *   tails are zeroed); `box` is null unless at least 8 cells are visible; `visibility`
   *   is max alpha / 255.
   * @throws {RangeError} when the delta is not finite or outside [0, 0.25]
   */
  step(dtSeconds) {
    if (!Number.isFinite(dtSeconds) || dtSeconds < 0 || dtSeconds > 0.25) {
      throw new RangeError('Delta must be finite and inside [0,.25] seconds');
    }
    if (dtSeconds > 0) {
      const count = Math.ceil(dtSeconds / MAX_SUBSTEP);
      const dt = dtSeconds / count;
      for (let substep = 0; substep < count; substep += 1) this.#evolve(dt);
    }
    return this.#snapshot();
  }

  /** Gaussian injection blob centred on the current source (Java updateInjection). */
  #updateInjection() {
    const injection = this.#injection;
    const sourceX = this.#sourceX * WIDTH;
    const sourceY = this.#sourceY * HEIGHT;
    for (let y = 0; y < HEIGHT; y += 1) {
      const dy = (y + 0.5 - sourceY) / 1.15;
      const dySquared = dy * dy;
      for (let x = 0; x < WIDTH; x += 1) {
        const dx = (x + 0.5 - sourceX) / 1.55;
        injection[y * WIDTH + x] = 2.05 * Math.exp(-0.5 * (dx * dx + dySquared));
      }
    }
  }

  /**
   * Curl of two coherent stream functions gives eddies without independent random
   * blobs; a constant mild rightward wind and an upward (warm/lighter) drift are added.
   * (Java updateFlow.)
   */
  #updateFlow(t) {
    const sinX1 = this.#sinX1;
    const cosX1 = this.#cosX1;
    const sinX2 = this.#sinX2;
    const cosX2 = this.#cosX2;
    const sinY1 = this.#sinY1;
    const cosY1 = this.#cosY1;
    const sinY2 = this.#sinY2;
    const cosY2 = this.#cosY2;
    const velocityX = this.#velocityX;
    const velocityY = this.#velocityY;
    const density = this.#density;

    for (let x = 0; x < WIDTH; x += 1) {
      const nx = (x + 0.5) / WIDTH;
      const a = TAU * 2 * nx + 0.47 * t;
      const b = TAU * 4.3 * nx - 0.31 * t + 1.7;
      sinX1[x] = Math.sin(a);
      cosX1[x] = Math.cos(a);
      sinX2[x] = Math.sin(b);
      cosX2[x] = Math.cos(b);
    }
    for (let y = 0; y < HEIGHT; y += 1) {
      const ny = (y + 0.5) / HEIGHT;
      const a = TAU * 1.5 * ny - 0.37 * t;
      const b = TAU * 3.1 * ny + 0.23 * t;
      sinY1[y] = Math.sin(a);
      cosY1[y] = Math.cos(a);
      sinY2[y] = Math.sin(b);
      cosY2[y] = Math.cos(b);
      for (let x = 0; x < WIDTH; x += 1) {
        const i = y * WIDTH + x;
        const curlX = 0.0024 * TAU * 1.5 * sinX1[x] * cosY1[y]
          + 0.0008 * TAU * 3.1 * sinX2[x] * cosY2[y];
        const curlY = -0.0024 * TAU * 2 * cosX1[x] * sinY1[y]
          - 0.0008 * TAU * 4.3 * cosX2[x] * sinY2[y];
        const aboveSource = Math.max(0, this.#sourceY - ny);
        velocityX[i] = (0.032 + 0.018 * aboveSource + curlX) * WIDTH;
        velocityY[i] = (-0.105 - 0.035 * density[i] + curlY) * HEIGHT;
      }
    }
  }

  /** One bounded substep: advect, diffuse, fade, inject, clamp (Java evolve). */
  #evolve(dt) {
    this.#updateFlow(this.#time + 0.5 * dt);
    const density = this.#density;
    const transported = this.#transported;
    const next = this.#next;
    const velocityX = this.#velocityX;
    const velocityY = this.#velocityY;
    const injection = this.#injection;

    let beforeMass = 0;
    for (let i = 0; i < CELLS; i += 1) beforeMass += density[i];

    // Midpoint backtrace with bilinear sampling keeps smooth filaments attached to the
    // past field.
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const i = y * WIDTH + x;
        const middleX = x - 0.5 * dt * velocityX[i];
        const middleY = y - 0.5 * dt * velocityY[i];
        const fromX = x - dt * sampleField(velocityX, middleX, middleY);
        const fromY = y - dt * sampleField(velocityY, middleX, middleY);
        transported[i] = sampleField(density, fromX, fromY);
      }
    }

    const fade = Math.exp(-FADE * dt);
    const emitting = this.#emitting;
    let afterMass = 0;
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const i = y * WIDTH + x;
        const center = transported[i];
        const horizontal = (x > 0 ? transported[i - 1] : 0)
          + (x + 1 < WIDTH ? transported[i + 1] : 0) - 2 * center;
        const vertical = (y > 0 ? transported[i - WIDTH] : 0)
          + (y + 1 < HEIGHT ? transported[i + WIDTH] : 0) - 2 * center;
        let value = (center + dt * (DIFFUSION_X * horizontal + DIFFUSION_Y * vertical)) * fade;
        if (emitting) value += dt * injection[i];
        next[i] = Math.max(0, Math.min(MAX_DENSITY, value));
        afterMass += next[i];
      }
    }

    // Scalar backtracing is not mass-conservative. Prevent numerical mass creation after
    // the release stops (Java applies the same correction only while not emitting).
    if (!emitting && afterMass > beforeMass * fade && afterMass > 0) {
      const correction = Math.fround(beforeMass * fade / afterMass);
      for (let i = 0; i < CELLS; i += 1) next[i] *= correction;
    }

    this.#density = next;
    this.#next = density;
    this.#time += dt;
  }

  /**
   * Converts the current density field into the alpha texture and its mask-derived box.
   * The texture is the exact definition of the box, so metadata can never drift from
   * what is actually rendered.
   */
  #snapshot() {
    const alpha = new Uint8Array(CELLS);
    const density = this.#density;
    let minX = WIDTH;
    let minY = HEIGHT;
    let maxX = -1;
    let maxY = -1;
    let pixels = 0;
    let maximum = 0;
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const i = y * WIDTH + x;
        const value = Math.min(MAX_VISIBLE_ALPHA, Math.round(Math.fround(density[i] * 255)));
        if (value < VISIBLE_ALPHA) continue;
        alpha[i] = value;
        pixels += 1;
        maximum = Math.max(maximum, value);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    const box = pixels < MIN_BOX_PIXELS ? null : {
      x: minX / WIDTH,
      y: minY / HEIGHT,
      w: (maxX - minX + 1) / WIDTH,
      h: (maxY - minY + 1) / HEIGHT,
      score: maximum / 255,
      pixels,
      label: 'GAS_PLUME_SIMULATED',
    };
    return {
      width: WIDTH,
      height: HEIGHT,
      alpha,
      box,
      sourceX: this.#sourceX,
      sourceY: this.#sourceY,
      emitting: this.#emitting,
      visibility: maximum / 255,
    };
  }
}

/** Grid dimensions of every sample produced by {@link GasPlumeSimulation#step}. */
export const GAS_SIMULATION_GRID = Object.freeze({ width: WIDTH, height: HEIGHT });

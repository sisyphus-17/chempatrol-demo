import {mix, smooth} from "./plant-weather.js";

export const fract = x => x - Math.floor(x);

export function random(x, y) {
  const seed = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  return ((Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) ^ (seed >>> 19)) >>> 0) / 4294967296;
}

function cloudNoise(x, z) {
  const a = Math.floor(x), b = Math.floor(z);
  const u = smooth(0, 1, fract(x)), v = smooth(0, 1, fract(z));
  return mix(mix(random(a, b), random(a + 1, b), u), mix(random(a, b + 1), random(a + 1, b + 1), u), v);
}

export function skyPixels(width, height, sun, weather, now) {
  const pixels = new Float32Array(width * height * 4);
  const nightFade = smooth(-9, -2, sun.altitude);
  const columns = Array.from({ length: width }, (_, col) => {
    const angle = ((col + .5) / width - .5) * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const [sx, sy, sz] = sun.direction;
  const dusk = smooth(-10, -3, sun.altitude) * (1 - smooth(3, 14, sun.altitude));
  const cloud = Math.max(weather.cloud, weather.fog * .32);
  const shift = (now / 60_000 % 8192) * (.002 + .013 * weather.wind);
  for (let row = 0; row < height; row++) {
    const lat = ((row + .5) / height - .5) * Math.PI;
    const y = Math.sin(lat), horiz = Math.cos(lat);
    const zenith = Math.sqrt(Math.max(0, y)), ground = smooth(.06, .35, -y);
    const haze = 1 - zenith;
    const horizon = Math.exp(-Math.max(0,y)*3.25);
    for (let col = 0; col < width; col++) {
      const [x0, z0] = columns[col];
      const x = horiz * x0, z = horiz * z0;
      const dx = x / (Math.max(0, y) + .35) * 2.5 + shift, dz = z / (Math.max(0, y) + .35) * 2.5;
      const noise = .72 * cloudNoise(dx, dz) + .28 * cloudNoise(dx * 2.8 + 20, dz * 2.8);
      const cover = smooth(.91 - cloud * .79, 1.14 - cloud * .84, noise) * smooth(-.03, .13, y);
      const index = (row * width + col) * 4;
      pixels[index + 3] = 1;
      if (nightFade < 1) {
        // Low clouds and suspended moisture catch light from the plant at the horizon.
        const vapour = cloudNoise(dx*1.28+noise*.42,dz*.50+9.2);
        const wisps = smooth(.50,.83,vapour) * (.14+cloud*.58+weather.fog*.22);
        const backscatter = horizon*(1+.39*cloud+.42*weather.fog)*(1+.30*cover+.27*(noise-.45)+wisps);
        pixels[index]     = (.0068+.018*backscatter)*(1-.48*ground);
        pixels[index + 1] = (.0115+.028*backscatter)*(1-.40*ground);
        pixels[index + 2] = (.024+.036*backscatter)*(1-.36*ground);
        if (sun.evening) {
          // Blue-hour light falls off rapidly above the mountain rim. Keep
          // cloud variation fine enough to read in a telephoto view.
          const layer = cloudNoise(dx*1.7+20,dz*2.8+3);
          const sky = Math.exp(-Math.max(0,y)*6.5)*(1-.54*ground);
          const glow = sky*(.88+.43*layer+.4*wisps);
          pixels[index]     += glow*.014;
          pixels[index + 1] += glow*.051;
          pixels[index + 2] += glow*.153;
        }
        if (nightFade === 0) continue;
      }
      const beam = Math.max(0, x * sx + y * sy + z * sz);
      const glow = (Math.pow(beam, 8) * .13 + Math.pow(beam, 570) * 2.5) * sun.direct * (1 - .85 * cloud);
      const warmth = dusk * haze ** 2 * Math.pow(Math.max(0, x * sx + z * sz), 3) * (1 - .6 * cloud);
      const shade = mix(.025, .74 - .28 * weather.rain, sun.daylight);
      const r = mix(mix(.008 + .022 * haze, .12 + .51 * haze, sun.daylight), shade, cover) + .68 * warmth + glow;
      const g = mix(mix(.015 + .032 * haze, .35 + .49 * haze, sun.daylight), shade * 1.07, cover) + .19 * warmth + glow * .78;
      const b = mix(mix(.036 + .061 * haze, .83 + .23 * haze, sun.daylight), shade * 1.18, cover) + .03 * warmth + glow * .50;
      pixels[index]     = mix(pixels[index],mix(r,mix(.016,.27,sun.daylight),ground),nightFade);
      pixels[index + 1] = mix(pixels[index + 1],mix(g,mix(.025,.32,sun.daylight),ground),nightFade);
      pixels[index + 2] = mix(pixels[index + 2],mix(b,mix(.043,.38,sun.daylight),ground),nightFade);
    }
  }
  return pixels;
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = ({data}) => {
    const {id, mode, width, height, sun, weather, now} = data;
    const pixels = skyPixels(width, height, sun, weather, now);
    self.postMessage({id, mode, width, height, pixels}, [pixels.buffer]);
  };
}

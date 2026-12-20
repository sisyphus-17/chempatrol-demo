const city = { name: "兰州", latitude: 36.05701, longitude: 103.83987, timezone: "Asia/Shanghai" };
const cacheKey = "chempatrol:weather:lanzhou-v2";
const refreshMs = 10 * 60_000;
const maxAgeMs = 45 * 60_000;
const time = new Intl.DateTimeFormat("zh-CN", { timeZone: city.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (a, b, weight) => a + (b - a) * weight;
export function smooth(low, high, value) {
  const t = clamp((value - low) / (high - low));
  return t * t * (3 - 2 * t);
}

export function solarAt(now) {
  // NOAA fractional-year equations. Model coordinates are east (+X), north (-Z).
  const date = new Date(now);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const yearEnd = Date.UTC(date.getUTCFullYear() + 1, 0, 1);
  const rad = Math.PI / 180;
  const g = 2 * Math.PI * ((now - yearStart) / (yearEnd - yearStart) - .5 / ((yearEnd - yearStart) / 86_400_000));
  const equation = 229.18 * (.000075 + .001868 * Math.cos(g) - .032077 * Math.sin(g)
    - .014615 * Math.cos(2 * g) - .040849 * Math.sin(2 * g));
  const declination = .006918 - .399912 * Math.cos(g) + .070257 * Math.sin(g)
    - .006758 * Math.cos(2 * g) + .000907 * Math.sin(2 * g) - .002697 * Math.cos(3 * g) + .00148 * Math.sin(3 * g);
  const minute = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const hourAngle = ((minute + equation + 4 * city.longitude) / 4 - 180) * rad;
  const lat = city.latitude * rad;
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const up = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  const north = Math.cos(lat) * Math.sin(declination) - Math.sin(lat) * Math.cos(declination) * Math.cos(hourAngle);
  const altitude = Math.asin(clamp(up, -1, 1)) / rad;
  return { direction: [east, up, -north], altitude, daylight: smooth(-8, 13, altitude),
    direct: smooth(-1, 18, altitude), lights: 1 - smooth(-7, 2, altitude),
    label: altitude < -6 ? "夜间" : altitude < 5 ? (east > 0 ? "晨曦" : "黄昏") : "白天" };
}

const weatherLabels = {
  0: "晴", 1: "少云", 2: "多云", 3: "阴", 45: "雾", 48: "雾凇",
  51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 56: "冻毛毛雨", 57: "冻毛毛雨",
  61: "小雨", 63: "中雨", 65: "大雨", 66: "冻雨", 67: "冻雨",
  71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒", 80: "阵雨", 81: "阵雨",
  82: "强阵雨", 85: "阵雪", 86: "强阵雪", 95: "雷雨", 96: "雷雨伴冰雹", 99: "强雷雨伴冰雹",
};

function readWeather(payload) {
  const current = payload.current;
  if (!current || ![current.time, current.weather_code, current.temperature_2m, current.cloud_cover].every(Number.isFinite)) {
    throw new Error("Missing current weather data");
  }
  const hour = payload.hourly?.time?.findIndex(epoch => Math.abs(epoch - current.time) < 3600);
  const visibility = payload.hourly?.visibility?.[hour];
  const code = current.weather_code;
  const snow = [71, 73, 75, 77, 85, 86].includes(code);
  const rain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  return {
    at: current.time * 1000,
    label: weatherLabels[code] ?? "天气已更新",
    temperature: current.temperature_2m,
    cloud: clamp(current.cloud_cover / 100),
    fog: code === 45 || code === 48 ? .85 : Number.isFinite(visibility) ? (1 - smooth(300, 3500, visibility)) * .65 : 0,
    rain: rain || (current.rain ?? 0) > 0 || (current.showers ?? 0) > 0
      ? clamp(.20 + 1.1 * ((current.rain ?? 0) + (current.showers ?? 0)) + (code === 65 || code >= 95 ? .30 : 0)) : 0,
    snow: snow || (current.snowfall ?? 0) > 0 ? clamp(.28 + 2 * (current.snowfall ?? 0)) : 0,
    wind: clamp((Number.isFinite(current.wind_speed_10m) ? current.wind_speed_10m : 0) / 42),
    windX: -Math.sin((Number.isFinite(current.wind_direction_10m) ? current.wind_direction_10m : 0) * Math.PI / 180),
  };
}

function loadCache() {
  try { return JSON.parse(localStorage.getItem(cacheKey) || "null"); } catch { return null; }
}

function createFeed() {
  let entry = loadCache();
  let loading = false, retryAt = 0, failed = false;
  window.addEventListener("storage", event => { if (event.key === cacheKey) entry = loadCache(); });

  async function refresh() {
    loading = true;
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: city.latitude, longitude: city.longitude,
      current: "temperature_2m,cloud_cover,weather_code,rain,showers,snowfall,wind_speed_10m,wind_direction_10m",
      hourly: "visibility", timeformat: "unixtime", timezone: city.timezone, past_hours: 1, forecast_hours: 2,
    });
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error("Weather HTTP " + response.status);
      const data = readWeather(await response.json());
      if (Math.abs(Date.now() - data.at) > maxAgeMs) throw new Error("Stale weather");
      entry = { saved: Date.now(), data };
      failed = false;
      try { localStorage.setItem(cacheKey, JSON.stringify(entry)); } catch {}
    } catch {
      failed = true;
      retryAt = Date.now() + 90_000;
    } finally { loading = false; }
  }

  return function read(now) {
    if (!document.hidden && !loading && now >= retryAt && now - (entry?.saved ?? 0) >= refreshMs) void refresh();
    const data = entry?.data;
    const recent = data && Math.abs(now - data.at) <= maxAgeMs;
    return { data: recent ? data : null, failed };
  };
}

let feed;
export function weatherAt(now) {
  feed ??= createFeed();
  return feed(now);
}

export function weatherLabel(solar, weather) {
  const { data, failed } = weather;
  const text = [city.name, solar.label, data ? data.label + " " + Math.round(data.temperature) + "°C" : failed ? "天气暂不可用" : "天气同步中"].join(" · ");
  const detail = data ? "Open-Meteo 兰州市区天气 · 数据时间 " + time.format(data.at) + (failed ? " · 最近一次同步结果" : "")
    : "兰州当地太阳高度自动控制昼夜。联网后同步 Open-Meteo 天气。";
  return { text, detail };
}


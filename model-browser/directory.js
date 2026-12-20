import {baseViews} from "./district/base-layout.js";

export const inspectionViews = {
  ...baseViews,
  refineryDeck: { name: "精馏平台与管廊", pos: [-27, 29, -6], at: [-94, 30, -105], fov: 43, spread: 110, roof: true },
  refineryPanorama: { name: "生产装置区鸟瞰", pos: [-246, 81, -162], at: [-25, 6, -53], fov: 43, spread: 245, roof: true },
  parkGate: { name: "厂门通勤站", pos: [-115,47,252], at: [-58,4.6,173], fov: 38, spread: 108, roof: true },
  parkDocks: { name: "装卸月台", pos: [146,17,-304], at: [119,1.8,-342], fov: 42, spread: 65, roof: true },
  parkCanal: { name: "仓储与水渠", pos: [-11,77,-144], at: [65,.5,-299], fov: 39, spread: 168, roof: true },
  parkCulvert: { name: "过路涵洞", pos: [-288.44,8.9,-198.06], at: [-315.84,-.25,-223.06], fov: 39, spread: 58, roof: true },
  rackbearing: { name: "主管廊横梁与管托", pos: [-81.08, 10.81, -45.32], at: [-83.45, 10.85, -47.1], fov: 34, spread: 10, roof: true, detailOrbit: true },
  utilitytie: { name: "T-402 冷却水支管", pos: [-89.8, 9.58, -47.85], at: [-92, 9.58, -50.04], fov: 38, spread: 11, roof: true, detailOrbit: true },
  batchbearing: { name: "CV-302 转角支座", pos: [-115, 8.45, 9.3], at: [-108.75, 11.08, 14.4], fov: 41, spread: 16, roof: false, detailOrbit: true },
  servicewalk: { name: "CV-103 检修走道", pos: [-113.5, 14.72, 87.58], at: [-109.7, 11.93, 93.5], fov: 48, spread: 15, roof: false, detailOrbit: true }
};

const groups = [
  ["兰州西固 · 炼化基地", Object.keys(baseViews)],
  ["厂区总览", ["campus", "refineryPanorama", "plan", "productiontransport"]],
  ["厂区周边", ["parkGate", "parkDocks", "parkCanal", "parkCulvert"]],
  ["输送栈桥与管廊", ["conveyor", "batchconveyor", "sludgeconveyor", "conveyorground", "rackbearing", "utilitytie", "batchbearing", "servicewalk"]],
  ["工艺装置", ["refineryDeck", "unit", "detail", "fieldsoap", "butadiene", "bdclose", "bdwalk", "fieldbd", "processcluster", "southprocess", "groundpatrol", "tanks", "aircooler"]],
  ["公用工程", ["wastewater", "powerexterior", "powerground"]],
  ["厂前与仓储", ["logistics", "technicalexterior", "forecourt", "forecourtground"]]
];
const aliases = {
  refineryBase: "厂区扩建 总览 西固 镇海炼化 对标", litTowers: "夜景 炼化夜景 塔群 管廊",
  towerLights: "夜景 灯光 蒸汽 循环水", recoveryDeck: "夜景 塔台 换热器",
  litPanorama: "夜景 全厂 鸟瞰", aromaticSky: "夜景 西区 空冷平台",
  northRail: "铁路 槽车 装卸 工业环线", rail: "南麓 铁路干线 支线 编组",
  baseLogistics: "公路发运 光伏 仓库",
  refineryDeck: "夜景 精馏塔 操作平台 巡检照明", refineryPanorama: "夜景 全厂 灯光 装置区 总览",
  parkGate: "班车 通勤 乘客", parkDocks: "仓库 装车 卸货 叉车 货车 托盘",
  parkCanal: "仓储 水面 水渠", parkCulvert: "排水 河道 桥涵",
  rackbearing: "管架 钢架 支撑 东西主管廊",
  utilitytie: "冷却水 回收区 支管接入 主管廊",
  batchbearing: "CV-301 北侧配料栈桥 廊桥 转运平台 桥底",
  servicewalk: "CV-101 松香上料栈桥 廊桥 检修平台 通道",
  conveyor: "松香上料 廊桥 输送带", batchconveyor: "配料 廊桥",
  aircooler: "空冷 风机", tanks: "储罐区 球罐 柱罐"
};
const fold = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[\s\-–—_·/]+/gu, "");
const searchTerms = value => value.trim().split(/\s+/u).filter(Boolean).map(fold);

function row(key, title, hint, type, extra = "") {
  return { key, title, hint, type, match: fold([key, title, hint, extra].join(" ")) };
}
function action(item, selected) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.browserTarget = item.key;
  button.dataset.targetType = item.type;
  button.setAttribute("aria-pressed", String(item.key === selected));
  const name = document.createElement("b");
  name.textContent = item.title;
  button.append(name);
  if (item.hint && item.hint !== item.title) {
    const hint = document.createElement("small");
    hint.textContent = item.hint;
    button.append(hint);
  }
  return button;
}

export function createDirectory({ api, metadata, scenes, buildings, titleOf, robotCount }) {
  const list = document.querySelector("#browser-directory");
  const count = document.querySelector("#browser-directory-count");
  const field = document.querySelector("#browser-search");
  const search = field.parentElement;
  field.type = "search";
  field.autocomplete = "off";
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "browser-clear";
  clear.textContent = "清除";
  clear.setAttribute("aria-label", "清除搜索");
  clear.hidden = true;
  function clearQuery() {
    field.value = "";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
  }
  clear.addEventListener("click", clearQuery);
  field.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && field.value) {
      event.preventDefault();
      event.stopPropagation();
      clearQuery();
    } else if (field.value.trim() && (event.key === "Enter" || event.key === "ArrowDown")) {
      const hits = [...list.querySelectorAll("[data-browser-target]")];
      if (event.key === "Enter" && hits.length === 1) {
        event.preventDefault();
        const key = hits[0].dataset.browserTarget;
        hits[0].click();
        list.querySelector('[data-browser-target="'+CSS.escape(key)+'"]')?.focus();
      } else if (event.key === "ArrowDown" && hits.length) {
        event.preventDefault();
        reveal(hits[0]);
        hits[0].focus();
      }
    }
  });
  search.append(clear);

  const indexed = new Map(scenes.map(([key, view]) => [key,
    row(key, titleOf(view), view.walk_start ? "步行" : "", "scene", aliases[key])]));
  const collected = new Set();
  const sections = groups.map(([label, keys]) => {
    const items = keys.filter(key => indexed.has(key)).map(key => { collected.add(key); return indexed.get(key); });
    return {label, items};
  });
  const other = [...indexed.values()].filter(item => !collected.has(item.key));
  if (other.length) sections.push({ label: "其他场景", items: other });
  const priority = ["R-201","D-101","BD-V-101","BD-V-102","BD-V-103","SP-701","TK-301","E-201","P-101A","T-401"];
  const deviceKeys = [...api.equipment.entries.keys()];
  const devices = [...priority.filter(key=>api.equipment.entries.has(key)), ...deviceKeys.filter(key=>!priority.includes(key))].map(key => {
    const kind = api.equipment.entries.get(key).layout?.kind;
    const names = {spherical_pressure_tank:"球形储罐",fractionation_column:"分馏塔",pump:"泵组",heat_exchanger:"换热器",
      air_cooler:"空冷器",atmospheric_tank:"立式储罐",agitated_kettle:"搅拌釜",horizontal_receiver:"卧式容器",vertical_vessel:"立式容器"};
    const title = metadata.equipment_names?.[key];
    const modelName = title && title !== key ? title : names[kind] || key;
    return row(key,modelName,key,"equipment",names[kind]);
  });
  const references = [];
  let currentMode = "", currentQuery = "", catalogPromise;
  function indexReferenceCatalog() {
    if(catalogPromise)return;
    catalogPromise=fetch(new URL("../assets/model-equipment.json",import.meta.url)).then(res=>{
      if(!res.ok)throw Error("设备目录加载失败");
      return res.json();
    }).then(catalog=>{
      for(const item of catalog.items)if(item.coordinateSpace==="model-local"&&item.positionStatus==="unverified"){
        references.push(row(item.tag,item.name,item.deviceId+" · 位置待核实","reference"));
      }
      if(list.isConnected)render(currentMode,currentQuery);
    }).catch(()=>{catalogPromise=null;});
  }
  list.addEventListener("click", event=>{
    const target=event.target.closest('[data-target-type="reference"]');
    if(!target)return;
    event.stopImmediatePropagation();
    const stage = api.equipment.snapshot().stage === 3 ? 3 : 2;
    const route="#/twin/model/"+encodeURIComponent(target.dataset.browserTarget)+"/"+stage;
    if(window.parent!==window&&window.parent.location.origin===location.origin)window.parent.location.hash=route;
    else location.assign(new URL("../index.html"+route,import.meta.url));
  },true);
  const rooms = buildings.map(([key, view]) => row(key, titleOf(view), "", "building"));
  const opened = new Set([groups[1][0]]);
  let lastSelection = "", previousButton = null;

  function section(label, items, selected, searchActive) {
    const el = document.createElement("details");
    el.className = "browser-scene-group";
    el.open = searchActive || opened.has(label) || items.some(item => item.key === selected);
    const heading = document.createElement("summary");
    const name = document.createElement("span");
    const quantity = document.createElement("small");
    name.textContent = label;
    quantity.textContent = items.length;
    heading.append(name, quantity);
    heading.addEventListener("click", () => {
      if (searchActive) return;
      if (el.open) opened.delete(label); else opened.add(label);
    });
    const body = document.createElement("div");
    body.className = "browser-group-rows";
    body.append(...items.map(item => action(item, selected)));
    el.append(heading, body);
    return el;
  }

  function reveal(button) {
    const parent = button.closest("details");
    if (parent) parent.open = true;
    if (!list.clientHeight) return;
    const bounds = list.getBoundingClientRect(), item = button.getBoundingClientRect();
    if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
    else if (item.top < bounds.top) list.scrollTop += item.top - bounds.top;
  }
  function select(mode) {
    const tag = api.equipment.snapshot().tag;
    const key = mode === "equipment" ? tag : api.currentView;
    const token = mode + "/" + (key || "");
    if (token === lastSelection) return;
    lastSelection = token;
    previousButton?.setAttribute("aria-pressed", "false");
    const target = key ? list.querySelector('[data-browser-target="'+CSS.escape(key)+'"]') : null;
    if (target) { target.setAttribute("aria-pressed", "true"); reveal(target); }
    previousButton = target;
  }

  function render(mode, query) {
    currentMode=mode;currentQuery=query;
    if(mode==="equipment" || (mode==="scene"&&query))indexReferenceCatalog();
    const terms = searchTerms(query);
    const matches = item => terms.every(term => item.match.includes(term));
    const fragment = document.createDocumentFragment();
    const selected = mode === "equipment" ? api.equipment.snapshot().tag : api.currentView;
    let total = 0;
    clear.hidden = !query;
    if (mode === "scene") {
      for (const group of sections) {
        const hits = terms.length && terms.every(term => fold(group.label).includes(term))
          ? group.items : group.items.filter(matches);
        if (hits.length) { total += hits.length; fragment.append(section(group.label, hits, selected, !!terms.length)); }
      }
      if (terms.length) {
        const hits = devices.filter(matches);
        if (hits.length) { total += hits.length; fragment.append(section("设备", hits, null, true)); }
      }
    } else if (mode !== "patrol") {
      const hits = (mode === "equipment" ? devices : rooms).filter(matches);
      total = hits.length;
      fragment.append(...hits.map(item => action(item, selected)));
    }
    if(mode==="equipment" || (mode==="scene"&&terms.length)){
      const hits=references.filter(matches);
      if(hits.length){total+=hits.length;fragment.append(section("台账示意模型 · 位置待核实",hits,null,!!terms.length));}
    }
    if (!total && mode !== "patrol") {
      const empty = document.createElement("p");
      empty.className = "browser-empty";
      empty.textContent = query ? "没有找到匹配项" : "暂无可浏览对象";
      fragment.append(empty);
    }
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    count.textContent = mode === "patrol" ? robotCount+" 台" : total+" 项";
    field.setAttribute("aria-label", {scene:"搜索场景、设备名称或位号",equipment:"搜索设备名称或位号",building:"搜索厂房或楼层",patrol:"搜索"}[mode]);
    if (mode === "scene") field.placeholder = "搜索场景、设备或位号";
    lastSelection = "";
    // While typing, keep results at the top instead of scrolling past them to the old selection.
    previousButton = list.querySelector('[aria-pressed="true"]');
    if (terms.length) lastSelection = mode+"/"+(selected || "");
    else select(mode);
  }
  function capture(mode) {
    return {mode, query: field.value, scroll: list.scrollTop, collapsed: document.body.classList.contains("browser-collapsed")};
  }
  function restore(state) {
    if (state.query) {
      field.value = state.query;
      field.dispatchEvent(new Event("input", {bubbles: true}));
      if (!state.collapsed) field.focus({preventScroll: true});
    }
    list.scrollTop = state.scroll;
  }
  return {render, select, capture, restore};
}


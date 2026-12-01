// V7.1 register supplements for the soap equipment whose shell exists in the GLB
// but whose footprint was omitted from equipment_layout. Centres are the plinth
// centres measured in the shipped GLB. Model coordinates use X/Y in plan, Z up.
const soapBodies = {
  "F-101A": ["filter", -98, -53], "F-101B": ["filter", -95, -53], "F-201": ["filter", -114, -63],
  "E-201": ["heat_exchanger", -108, -63], "TK-301": ["atmospheric_tank", -126, -69],
  "TK-302": ["atmospheric_tank", -126, -56],
  "P-101A": ["pump", -110.75, -69], "P-102A": ["pump", -103.75, -69],
  "P-103A": ["pump", -97.75, -69], "P-104A": ["pump", -84.75, -63],
  "P-105A": ["pump", -113.75, -58], "P-106A": ["pump", -86.75, -48]
};
const envelopes = { filter: [3, 1.8, 3.77], heat_exchanger: [5.7, 2, 3.27],
  atmospheric_tank: [6.8, 7.8, 9.5], pump: [4.65, 1.65, 2.65] };

// Centreline samples on the upper belt face of each GLB segment, in glTF world metres.
export const beltRuns = {
  "CV-101": [[[-131.35,3.253,128.646],[-131.35,11.749,95.354]],[[-131.632,11.85,95.65],[-108.668,11.85,95.65]],[[-107.65,11.85,94.632],[-107.65,11.85,51.368]],[[-108.667,11.85,50.35],[-121.633,11.85,50.35]]],
  "CV-201": [[[-69.38,2.58,144.262],[-97.62,7.98,144.262]],[[-98.38,7.98,144.262],[-131.62,7.98,144.262]],[[-131.262,7.98,144.62],[-131.262,7.98,130.38]]],
  "CV-301": [[[-107.526,11.88,50.62],[-107.526,11.88,14.38]],[[-107.92,11.88,14.774],[-70.38,11.88,14.774]],[[-69.226,11.88,13.62],[-69.226,11.88,-30.62]]],
  "CV-401": [[[-185.38,3.98,-152.004],[-209.62,6.58,-152.004]],[[-210.38,6.58,-152.004],[-224.62,6.58,-152.004]]],
};
// Equipment omitted from the original process layout. X/Z are the existing
// gallery or hopper centre in the authored campus, in glTF world metres.
const handlingLayouts={
  "CV-102":[-132,95,5.3,5.3,11.39,13.40],"CV-103":[-108.3,95,5.3,5.3,11.39,13.40],
  "CV-104":[-108.3,51,5.3,5.3,11.39,13.68],"CV-202":[-98,145,4.1,4.1,7.58,9.53],
  "CV-203":[-132,145,4.1,4.1,7.58,9.53],"CV-204":[-132,130,4.1,4.1,7.58,9.34],
  "CV-402":[-210,-151.5,3.3,3.1,6.18,8.12],
  "CV-H-101":[-132,130,4.1,4.1,.5,5],"CV-H-102":[-122,51,3,3,4.25,13.45],
  "MH-H-201":[-69,145,4.1,4.1,.32,4.18],"MH-CH-201":[-132,130,.8,.8,4.9,7.60]
};
export function registeredLayout(tag, layout) {
  if (layout) return layout;
  if (Object.hasOwn(handlingLayouts,tag)){
    const [x,z,w,d,bottom_m,top_m]=handlingLayouts[tag];
    return {tag,kind:/^CV-\d+$/.test(tag)?"conveyor_transfer":"material_chute",unit:"MATERIAL_HANDLING",
      center:[x,-z],size:[w,d],bottom_m,top_m};
  }
  if(tag==="WW-P-101A"||tag==="WW-P-101B")
    return {tag,kind:"pump",unit:"WASTEWATER",center:[-199.25,tag.endsWith("A")?135.5:141.5],size:[4.65,1.65],bottom_m:0,top_m:2.12};
  if(tag==="CR-101")
    return {tag,kind:"crusher",unit:"SOAP",center:[-122,-51],size:[3.8,4.2],bottom_m:.55,top_m:4.25};
  if (tag==="CV-302" || tag==="CV-303" || tag==="CV-304")
    return {tag,kind:"conveyor_transfer",unit:"MATERIAL_HANDLING",center:[tag==="CV-302"?-108.3:-70,tag==="CV-304"?31:-14],
      size:[4.3,4.3],bottom_m:11.48,top_m:13.43};
  if (tag === "MH-BN-301" || tag === "MH-BN-302")
    return { tag, kind:"dry_hopper", center:[-70,tag.endsWith("301")?5:31], size:[5.2,5.2], bottom_m:0, top_m:11.6, unit:"MATERIAL_HANDLING" };
  if (Object.hasOwn(beltRuns,tag)) {
    const points=beltRuns[tag].flat(), xs=points.map(p=>p[0]), zs=points.map(p=>p[2]);
    const west=Math.min(...xs)-1.4, east=Math.max(...xs)+1.4, north=Math.min(...zs)-1.4, south=Math.max(...zs)+1.4;
    return {tag, kind:"belt_conveyor", unit:"MATERIAL_HANDLING", center:[(west+east)/2,-(north+south)/2],
      size:[east-west,south-north],bottom_m:0,top_m:Math.max(...points.map(p=>p[1]))+1.7};
  }
  if (tag==="WW-EQ-101" || tag==="WW-BIO-101"){
    const bio=tag==="WW-BIO-101";
    return {tag,kind:bio?"aeration_basin":"equalization_basin",unit:"WASTEWATER",center:bio?[-178,130]:[-216,129.5],
      size:[bio?36.4:27.4,35.4],bottom_m:0,top_m:4.4};
  }
  const row = soapBodies[tag];
  if (!row) return undefined;
  const [kind, x, y] = row, [width, depth, top] = envelopes[kind];
  return { tag, kind, unit: "SOAP", center: [x, y], size: [width, depth], bottom_m: .55, top_m: top };
}

// Profiles describe the physical principle. No dimension below is a process setpoint.
const profiles = {
  material_chute: ["散料受料与落料装置","沿实体开口展示受料口、溜槽和出料位置。流向为原理示意。","落料路径"],
  conveyor_transfer: ["输送转运站","沿头部滚筒、转运溜槽和下方承接位置展示散料路径。落料与传动结构为示意。","转运落料"],
  crusher: ["松香破碎机", "沿原模型的上料斗、封闭机壳和下方出料槽展示固料通过方向。破碎机构型式待设备图确认。", "固料路径"],
  belt_conveyor: ["带式输送机", "沿模型中各段上行承载带标出固料输送方向，物料在转运位置换段。", "承载带方向"],
  equalization_basin: ["污水调节池", "剖面沿现有池壁和水面展开，可观察池底、蓄水空间与上方走道。", "调节池水体"],
  aeration_basin: ["生化曝气池", "水体剖面显示原模型的池底配气管。气泡从已建模的低位配气管向水面上升。", "池内水体", "曝气气泡"],
  dry_hopper: ["固体配料受料斗", "上部料斗承接散料，锥斗收窄至底部出料口。堆料外形按重力落料示意。", "落料路径", "堆积区"],
  filter: ["密闭过滤器", "进料进入滤元外侧，穿过滤材后汇入滤元内部，再由出料口引出。滤元形式为原理示意。", "滤前侧", "滤后侧"],
  heat_exchanger: ["管壳式换热器", "管侧介质在换热管内流动，壳侧介质经折流缺口绕过管束。两侧通过管壁换热。", "管侧", "壳侧"],
  pump: ["卧式泵组", "泵轴与电机同轴。介质从叶轮中心进入，经叶道到达外缘，再由泵壳排出。", "吸入", "排出"],
  agitated_kettle: ["搅拌容器", "顶置驱动连接搅拌轴与桨叶。循环轨迹示意釜内局部混合。", "物料", "釜内循环"],
  buffer: ["缓冲储液容器", "保留液面和气相空间，标出已登记的进出料位置。", "液相", "进出料"],
  atmospheric_tank: ["立式储罐", "筒体内显示水平液面及上方气相空间。填充高度为示意值。", "液相", "气相空间"],
  spherical_pressure_tank: ["球形储罐", "液相沿球壳下部充填，水平界面以上为气相空间。", "液相", "气相空间"],
  horizontal_receiver: ["卧式缓冲容器", "液相沿筒体及两端封头下部充填，液面保持水平。", "液相", "气相空间"],
  vertical_vessel: ["立式容器", "显示筒体有效容积、液面及已登记接口。具体内件形式待设备图确认。", "液相", "气相空间"],
  fractionation_column: ["分馏塔", "示例塔板留有降液通道，分别展示上升气相和向下溢流的液相。塔板型式与层数为示意。", "下降液相", "上升气相"],
  caustic_wash: ["碱洗接触区", "按位号展示碱液支线和物料进出口。接触区仅表示两相接触，内件型式待设备图确认。", "物料", "洗涤接触区"],
  water_wash: ["水洗接触区", "显示与碱洗罐、分离罐相连的物料路径。水洗接触区与下部液相按功能示意。", "物料", "洗涤接触区"],
  separator: ["分离罐", "上下液相以水平界面分隔，展示已登记工艺接口和密闭排液去向。界面高度为示意值。", "下层液相", "上层液相"],
  air_cooler: ["空冷器", "管内介质沿换热管排流动，空气从管排下方进入并经顶部风机排出。", "管内介质", "空气"]
};
const byTag = { "V-202": "buffer", "B-101": "buffer", "BD-TK-101": "buffer", "BD-TK-102": "buffer",
  "BD-V-101": "caustic_wash", "BD-V-102": "water_wash", "BD-V-103": "separator" };
export function sectionProfile(tag, kind) {
  if(Object.hasOwn(beltRuns,tag))return {key:"belt_conveyor",title:tag==="CV-301"?"北侧配料输送线":"带式输送机",
    detail:"沿承载带查看输送方向，在转接处查看物料经溜槽下落的位置。",legend:["承载带方向","转运落料"]};
  const key = byTag[tag] || kind;
  if (!Object.hasOwn(profiles, key)) return null;
  const [title, description, first, second] = profiles[key];
  let detail = description;
  if (key==="dry_hopper" && (tag==="MH-BN-301" || tag==="MH-BN-302")){
    const inlet=tag==="MH-BN-301"?"输送带侧面的溜槽":"输送带末端的溜槽";
    detail=inlet+"经下料管接入圆筒锥底仓。接料方式与仓内堆料按模型示意，实物构造待核实。";
  }
  return { key, title, detail, legend: [first, second].filter(Boolean) };
}
// Keep flow paths distinct by hue and lightness under the same light as the metal shell.
export const sectionColors = [0x829c9e, 0xb5a187];
export const sectionBackdrop = {night: 0x292d2e, day: 0x5f6263};
const portNames = { feed: "进料口", product: "出料口", utility: "公用接口", top: "顶部接口",
  coolant: "壳侧入口", coolant_out: "壳侧出口", drain: "排液口" };
export function portName(key) { return portNames[key] || key; }
export function linkService(link) {
  if (link.kind === "closed_drain_interface") return "drain";
  if (["V-202", "V-201", "BD-TK-101", "BD-P-102A"].includes(link.source)) return "supply";
  if (link.source_port?.startsWith("coolant") || link.target_port?.startsWith("coolant")) return "utility";
  return link.kind === "process" ? "process" : "other";
}
export const serviceLabels = {process:"工艺物料", supply:"配液支线", utility:"换热接口", drain:"密闭排液", other:"设备接口"};
export function equipmentConnections(report, tag) {
  const name = t => (report.equipment_names?.[t] ? report.equipment_names[t] + " " : "") + t;
  const rows = new Map();
  for (const link of report.connections || []) {
    const incoming = link.target === tag;
    if (!incoming && link.source !== tag) continue;
    const service = linkService(link);
    const prefix = service === "process" ? (incoming ? "工艺上游" : "工艺下游") :
      serviceLabels[service] + (incoming ? "来自" : "去向");
    const local = incoming ? link.target_port : link.source_port;
    const other = incoming ? link.source : link.target;
    const row = name(other) + "（" + portName(local) + "）";
    if (!rows.has(prefix)) rows.set(prefix, new Set());
    rows.get(prefix).add(row);
  }
  const lines=[...rows].map(([prefix, items]) => prefix + "　" + [...items].join("、"));
  const supply=(report.connections||[]).filter(link=>link.target===tag&&linkService(link)==="supply");
  if(supply.some(inlet=>(report.connections||[]).some(outlet=>outlet.source===tag&&
    outlet.source_port===inlet.target_port&&linkService(outlet)==="drain")))
    lines.push("接口核对　配液与排液共用同一模型登记口，现场接管待核对。");
  return lines.join("\n");
}
export function processLineFor(report, tag) {
  return report.monitored_lines?.find(line => line.tags.includes(tag))?.name || "";
}
export function ownedBody(meshes, tag) {
  const body = meshes.filter(mesh => {
    for (let node = mesh; node; node = node.parent) if (node.name === tag || node.userData?.name === tag) return true;
    return false;
  });
  return body.length ? body : meshes;
}


// Local metre coordinates use the same GLB origin as the dual-line campus. South is +Z.
export const baseZones = [
  {key:"westLights",name:"西区灯海",pos:[-1643,176,92],at:[-1146,40,-669],fov:16.3,note:"西固西区 · 加氢塔列与炼油联合装置"},
  {key:"towerForest",name:"深冷塔林",pos:[841,93,-943],at:[-288,27,-1258],fov:12.3,note:"沿空冷平台远眺 · 急冷与深冷分离塔群"},
  {key:"steelStreet",name:"塔下长街",pos:[-1144,7.5,-298],at:[-1317,44.4,-377],fov:35.8,detailOrbit:true,note:"西区低位视角 · 沿加氢装置南路西望"},
  {key:"worksAerial",name:"联合装置全景",pos:[-1486,318,221],at:[-879,18,-711],fov:22.7,note:"西南侧高空 · 炼油、储运与芳烃装置"},
  {key:"tankSky",name:"罐顶天际线",pos:[-2098,54,-1806],at:[-756,35,-1430],fov:8.65,detailOrbit:true,note:"西北原油罐组 · 越过浮顶罐远眺芳烃塔林"},
  {key:"litTowers",name:"塔群低空巡览",pos:[53,41,48],at:[-79,25,-127],fov:36,note:"双产线核心区 · 精馏塔与立体管廊"},
  {key:"recoveryDeck",name:"回收装置近景",pos:[-192,68,-13],at:[-53,37,-117],fov:43,note:"回收钢架 · 塔台与换热层"},
  {key:"towerLights",name:"塔台与冷却塔",pos:[25,45,-71.7],at:[-98,40,-113],fov:35,note:"沿精馏塔列西望 · 环台照明与冷却塔蒸汽"},
  {key:"litPanorama",name:"基地斜俯视",pos:[425,204,398],at:[-237,22,-260],fov:41,note:"西固河谷 · 双产线与西区装置群"},
  {key:"aromaticSky",name:"芳烃装置天际线",pos:[-533,79,-1121],at:[-747,35,-1500],fov:33,note:"西区 · 空冷平台与芳烃塔林"},
  {key:"westDeck",name:"西区塔台近景",pos:[-1461,41,-1008],at:[-1333,32,-965],fov:40,note:"西区 · 常减压塔列与检修平台"},
  {key:"sphereDeck",name:"球罐检修栈桥",pos:[1034,35,-434],at:[971,15,-561],fov:40,note:"东区 · 轻烃球罐与罐顶步道"},
  {key:"refining", name:"炼油联合装置", pos:[-980,246,-273], at:[-1450,22,-771], note:"西区 · 常减压、催化双器与焦化钢架"},
  {key:"aromatics", name:"芳烃装置", pos:[-357,167,-1017], at:[-689,26,-1395], note:"西区 · 抽提、塔列与空冷平台"},
  {key:"ethylene", name:"乙烯联合装置", pos:[594,186,-963], at:[164,26,-1410], note:"中区 · 裂解炉列、急冷与压缩"},
  {key:"polymers", name:"聚烯烃与新材料", pos:[1490,200,-796], at:[1188,25,-1271], note:"东区 · 聚合装置、颗粒料仓与包装"},
  {key:"chemicals", name:"精细化工", pos:[555,182,-315], at:[340,18,-661], note:"中区 · 精馏回收与中试车间"},
  {key:"crudeFarm", name:"原油罐区", pos:[-985,316,-965], at:[-1463,12,-1400], note:"西北侧 · 浮顶罐组与原料泵房"},
  {key:"lightFarm", name:"轻烃与成品罐区", pos:[831,155,-232], at:[1127,17,-617], note:"东区 · 球罐、拱顶罐与成品储运"},
  {key:"utilities", name:"热电与公用工程", pos:[-1124,178,406], at:[-1536,27,-75], note:"西区 · 循环水、热电联产与变电场"},
  {key:"waterReuse", name:"水处理与回用", pos:[-1761,237,1041], at:[-1483,6,445], note:"西南侧 · 澄清、生化处理与调蓄"},
  {key:"baseLogistics", name:"仓储物流", pos:[1377,249,1154], at:[938,14,611], note:"东南侧 · 立体库、光伏屋顶与公路装车"},
  {key:"research", name:"研发与管理", pos:[263,168,882], at:[-8,15,497], note:"南门 · 研发楼群与中心广场"},
  {key:"northRail",name:"北侧油品站",pos:[-587,82,-1635],at:[-931,6,-1881],pin:[-688,6,-1933],note:"工业环线 · 槽车编组、装卸栈台与罐区"},
  {key:"rail",name:"南侧铁路货场",pos:[642,38,1267],at:[546,8,1173],fov:42,note:"南麓东西向干线 · 仓储支线与龙门吊"}
];
export const baseOverview={key:"refineryBase",name:"西固炼化基地全景",pos:[695,3090,3865],at:[-17,0,-169],note:"原厂扩建 · 约 4 × 3 公里主体范围"};
export const baseViews=Object.fromEntries([baseOverview,...baseZones].map(zone=>[zone.key,{
  name:zone.name,pos:zone.pos,at:zone.at,fov:zone.fov??(zone===baseOverview?42:45),
  spread:zone===baseOverview?2200:440,roof:true,detailOrbit:zone.detailOrbit
}]));

export const baseReference={
  source:"https://zrcc.sinopec.com/zrcc/info/gsjj/A134005004Gone1.shtml",
  metrics:[
    ["原油加工","4,000 万吨级"],["乙烯","250 万吨/年"],["丙烯","300 万吨/年"],
    ["聚烯烃","300 万吨/年"],["罐储","约 1,800 万 m³"]
  ]
};

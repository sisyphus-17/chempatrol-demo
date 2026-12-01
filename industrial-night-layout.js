// Dimensions in metres, surveyed from the installed campus mesh and its actual guardrail levels.
// Linear sRGB of a 4500 K Planckian source relative to a 4400 K photographic white balance.
export const led4500K = [0.9497, 0.9684, 1.0];
export const towers = [
  ["T-401",-119,-94,3.92,63.72,8],
  ["T-402",-99,-94,3.42,51.72,6],
  ["T-403",-82,-94,2.82,40.72,4],
  ["T-404",-118,-125,3.22,48.72,6],
  ["T-405",-98,-125,4.13,70.72,8],
  ["T-406",-82,-125,2.72,37.72,4],
  ["T-411",-55,-94,3.62,56.72,7],
  ["T-412",-32,-95,3.22,44.72,5],
  ["T-413",-52,-125,3.12,35.72,4],
  ["T-414",-28,-125,3.82,60.72,7],
  ["T-501",20,-7,2.92,35.72,4],
  ["T-502",37,-29,5.47,43.72,5],
  ["T-503",59,-27,3.52,57.72,7],
  ["T-504",83,-37,3.32,46.72,5]
];
const racks = [
  ["Main_east_west",-135.5,-50.45,225.5,-50.45,12.54],
  ["Main_north_south",0.42,-139.5,0.42,75.5,14.53],
  ["Recovery_north_tie",-132.5,-73.38,104.5,-73.38,11.53],
  ["Tank_header",127.42,-141.5,127.42,65.5,10.53],
  ["Utility_feed",-225.5,-51.4,-141.5,-51.4,10.53]
];
const tanks = [
  [145,3,25.87,10.86],
  [181,3,24.47,10.51],
  [216,3,25.87,10.86],
  [145,-38,24.47,10.51],
  [181,-38,25.87,10.86],
  [216,-38,24.47,10.51],
  [145,-93,15.95,9.95],
  [180,-93,19.95,10.95],
  [216,-93,14.95,8.95],
  [145,-132,20.95,9.95],
  [180,-132,15.95,10.95],
  [216,-132,18.95,8.95]
];
export const cabinets = [
  [24,1.71,76.26],
  [101,1.71,75.26],
  [-126,1.71,76.26],
  [-76,1.71,75.26]
];
export const flare = [-228, 0, -160];
export const grid = {origin: [-252, -4, -180], size: [84, 16, 60], step: 6, slots: 8};

export function lightingPlan(){
  const fixtures = [];
  function add(kind, at, aim, angle, reach, intensity, base, support) {
    const delta = aim.map((v, i) => v - at[i]);
    const length = Math.hypot(...delta);
    fixtures.push({kind, at, aim, axis: delta.map(v => v / length), angle, reach, intensity, base, support});
  }
  for (const [index, [, x, z, radius, top, tiers]] of towers.entries()) {
    for (let level = 0; level < tiers; level++) {
      const floor = 8 + level * 7.5;
      for (let side = 0; side < 2; side++) {
        const theta = .61 + (level % 2) * .58 + (index % 3) * .27 + side * Math.PI;
        const dx = Math.cos(theta), dz = Math.sin(theta), r = radius + .32;
        add("platform", [x+r*dx, floor+2.25, z+r*dz],
          [x+(radius-.43)*dx-1.15*dz, floor-.25, z+(radius-.43)*dz+1.15*dx],
          51, 11, 38, floor, true);
      }
    }
    // A low oblique wash models the column shell independently of its platforms.
    add("tower", [x+radius+3.8, 1.25, z+radius+1.6], [x, Math.min(17,top*.32), z], 32, 38, 425, .22, true);
    add("tower",[x-radius-4.7,1.45,z+radius+4.1],[x,top*.53,z],30,top*.72,650,.22,true);
  }
  for (const [,x1,z1,x2,z2,h] of racks) {
    const dx=x2-x1,dz=z2-z1,length=Math.hypot(dx,dz),ux=dx/length,uz=dz/length;
    const count=Math.ceil(length/12);
    for(let i=0;i<=count;i++){
      const f=i/count, x=x1+f*dx, z=z1+f*dz;
      const edge=3.12;
      add("rack",[x+uz*edge,h+1.7,z-ux*edge],
        [x+ux*3.6-uz*.7,h-3.6,z+uz*3.6+ux*.7],55,23,176,h-.52,true);
    }
  }
  for (const [i,[x,z,top,r]] of tanks.entries()) {
    const sign = i%6<3 ? 1 : -1;
    const at=[x-r*.94, 11.4, z+sign*(r+5.4)];
    add("mast",at,[x+1,top*.62,z],34,45,780,.2,true);
    add("grade",[x+r*.83,1.25,z+sign*(r+2.9)],[x+r*.28,top*.55,z],29,30,230,.24,true);
  }
  // Service doors and access aisles get individual pools. The fence has no wash.
  const service=[[-131,39],[-74,40],[-128,81],[-78,81],[27,37],[101,37],[23,76],[101,75],
    [-59,26],[-13,23],[-177,-66],[-197,-86],[39,142],[23,144],[-15,166],[16,166],
    [139,122],[-187,103],[-103,101],[-118,-63],[-39,-58],[52,-65],[-216,-89]];
  for (const [i,[x,z]] of service.entries()) {
    const sign=i%2?1:-1;
    add("yard",[x,6.7,z],[x+sign*2.8,.12,z+(i%3?2:0)],55,19,153,.15,true);
  }
  for (const [x,y,z] of cabinets)
    add("cabinet",[x+.30, y+1.12, z+.68],[x,y-.16,z],46,5,8,y+.22,true);
  for(const side of [-1,1])
    add("flare",[flare[0]+side*.45,40.1,flare[2]],[flare[0]+side*.95,32,flare[2]+1.3],62,18,47,0,false);

  // These five runs follow the measured grating rows and deck elevations of the GLB.
  const galleries = [
    [-131,-75,[-142,-111,-80],[7.1,14.1,22.1,28.1]],
    [-66,-16,[-142,-111,-80],[6.6,13.1,20.1,25.1]],
    [-132,-76,[-44,-18.5,7],[5.6,11.6,18.1]],
    [15,91,[-1.7,1.7],[6.6,13.1]],
    [37.5,81,[51.5],[4.6]]
  ];
  for (const [left,right,rows,levels] of galleries) {
    for (const [level,floor] of levels.entries()) for (const [row,z] of rows.entries()) {
      const count=Math.ceil((right-left)/14), spacing=(right-left)/count;
      for(let i=0;i<=count;i++) {
        const x=left+2.3+(right-left-4.6)*i/count, side=(i+level+row)%2?1:-1;
        const edge=z+.76*side;
        add("gallery",[x,floor+2.65,edge],[x+(i===count?-1:1)*spacing*.32,floor-.65,z-side*1.45],63,21,178,floor,true);
      }
    }
  }
  // Existing curb light shells are already modeled. Fit glass below each housing.
  for (const z of [-166,-66,80,154]) for (let x=-227;x<=223;x+=25) {
    if (x===-152 || x===123) continue;
    add("street",[x,8.34,z],[x+3,.10,z+(z===154?6:-6)],61,43,1250,0,false);
  }
  // High-angle task lighting crosses the concrete aprons, valve bays and cooling service deck.
  const serviceBanks = [
    [-131,-137],[-99,-140],[-74,-137],[-60,-139],[-20,-137],[-130,-84],[-89,-84],[-45,-84],[-16,-84],
    [-131,-41],[-100,-42],[-78,-39],[-129,6],[-97,6],[-75,6],[-60,-41],[-18,-40],
    [14,-43],[49,-43],[90,-44],[18,9],[57,10],[91,9],[30,39],[55,38],[81,39],[96,72],
    [-59,18],[-14,19],[-56,74],[-16,73],[-228,37],[-168,37],[-228,72],[-169,72],
    [-225,-42],[-167,-42],[-226,13],[-166,13],[-227,-78],[-174,-77],[-228,-104],[-177,-104],
    [131,-54],[226,-54],[129,16],[225,18],[130,-147],[228,-147],[130,-82],[226,-81]
  ];
  for(const [i,[x,z]] of serviceBanks.entries()){
    const side=i%2 ? -1 : 1, sign=z<-70 || z>70 ? -1 : 1;
    add("area",[x,10.8,z],[x+side*6,.4,z+sign*8],62,39,2150,.2,true);
  }
  for(const x of [-215,-183]) for(const side of [-1,1]) {
    add("cooling",[x+side*12.7,2.1,-83.5],[x+side*10.8,9.7,-90],53,27,520,.2,true);
    add("cooling",[x+side*9.2,13.5,-80.6],[x+side*8.0,10.8,-87.8],57,20,220,12.1,true);
  }
  // An offset light at each end of the highest platform brings out the curved upper head.
  for (const [index,[,x,z,radius,top,tiers]] of towers.entries()) {
    const floor=8+(tiers-1)*7.5;
    for(const sign of [-1,1]) {
      const angle=.96+index*.51,dx=Math.cos(angle)*sign,dz=Math.sin(angle)*sign;
      add("crown",[x+(radius+.14)*dx,floor+1.8,z+(radius+.14)*dz],
        [x+(radius-.85)*dx,Math.min(top-.25,floor+4.5),z+(radius-.85)*dz],56,14,140,floor,true);
    }
  }
  return fixtures;
}

export function signature(lights) {
  let sum=2166136261;
  for(const l of lights)for(const x of [...l.at,...l.aim,l.angle,l.reach,l.intensity])sum=Math.imul(sum^Math.round(x*100),16777619);
  return sum>>>0;
}

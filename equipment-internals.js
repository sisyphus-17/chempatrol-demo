import { beltRuns, portName, sectionColors, sectionProfile } from "./equipment-process.js";
import earcut from "./assets/earcut.js";

const TAU = Math.PI * 2;
const shellHeights = { "M-101": 3.4, "D-101": 4.6, "B-101": 3.5, "V-201": 2.5,
  "V-202": 2, "R-201": 4.5, "V-203": 3.2 };

export function equipmentCutPlanes(material, plane) {
  const existing = material.clippingPlanes || [];
  // Cut the process equipment above its concrete foundation.
  return material.name === "V6 aged concrete plinth" ? existing : [...existing, plane];
}

const sectionSources = new WeakMap();
export const sectionMaterialSource = material => sectionSources.get(material) || material;

export function clippedEquipmentMaterial(source, plane, side) {
  const material = source.clone();
  material.side = side;
  material.clipShadows = true;
  material.clippingPlanes = equipmentCutPlanes(source, plane);
  // Three's material clone omits shader hooks. Keep brushing, reflections and work lights
  // attached to the source, including illumination installed after a direct section entry.
  // V7.1 bakes the readable vessel tag into the exterior paint texture.
  const coated = source.map && source.name.endsWith(" shell coating");
  material.onBeforeCompile = function(shader, renderer) {
    source.onBeforeCompile.call(this, shader, renderer);
    if (coated) shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
      "#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(.43, .48, .49);");
  };
  material.customProgramCacheKey = () => source.customProgramCacheKey() + (coated ? "/vessel-lining" : "");
  sectionSources.set(material, source);
  return material;
}

// A closed horizontal ring stack naturally gives tanks a flat free surface.
// At the movable cutting plane, intersect each ring to close the exposed fluid.
function liquidVolume(ctx, rings, color, name="液相", authoredSurface=false) {
  const {T, shape, mesh, material, caps} = ctx;
  const n = rings[0].length, xyz = [], faces = [];
  for (const ring of rings) for (const point of ring) xyz.push(...point);
  for (let k = 0; k < rings.length - 1; k++) for (let j = 0; j < n; j++) {
    const a = n*k+j, b = n*k+(j+1)%n;
    faces.push(a, a+n, b, b, a+n, b+n);
  }
  for (let j = 1; j < n-1; j++) {
    const top = (rings.length-1)*n;
    faces.push(0,j,j+1);
    if(!authoredSurface)faces.push(top,top+j+1,top+j);
  }
  const granular = name==="散料";
  // The original sphere has solid support posts that extend into the liquid.
  const filled = ctx.spherical;
  mesh(shape(xyz, faces), material(color, filled ? 1 : granular?.86:.29, false), name+"体积");
  const ends = new Float32Array(rings.length * 6), indices = [];
  for (let k=1; k<rings.length; k++) {
    const a=(k-1)*2;
    indices.push(a,a+1,a+2,a+2,a+1,a+3);
  }
  const cap = new T.BufferGeometry(), coords = new T.Float32BufferAttribute(ends, 3);
  cap.setAttribute("position",coords);
  cap.setIndex(indices);
  const face = mesh(cap, material(color, filled ? 1 : granular?.72:.38, false), name+"剖切面");
  face.frustumCulled = false;
  caps.push((nx,nz,dist) => {
    // Slabs that taper to zero width must still meet their neighbour on the plane.
    let any = false;
    for (let k=0; k<rings.length; k++) {
      const ring = rings[k];
      let min = Infinity, max = -Infinity, nearest = ring[0], best = Infinity;
      for (let i=0; i<n; i++) {
        const a = ring[i], b = ring[(i+1)%n], da = nx*a[0]+nz*a[2]+dist, db = nx*b[0]+nz*b[2]+dist;
        if (Math.abs(da)<best) { best=Math.abs(da); nearest=a; }
        if (da*db>0 || Math.abs(da-db)<1e-9) continue;
        const t = da/(da-db), along = -nz*(a[0]+(b[0]-a[0])*t)+nx*(a[2]+(b[2]-a[2])*t);
        min=Math.min(min,along); max=Math.max(max,along);
      }
      if (min>max) min=max=-nz*nearest[0]+nx*nearest[2];
      else any=true;
      const y=ring[0][1], inset=.0005-dist;
      coords.setXYZ(2*k,nx*inset-nz*min,y,nz*inset+nx*min);
      coords.setXYZ(2*k+1,nx*inset-nz*max,y,nz*inset+nx*max);
    }
    face.visible=any; coords.needsUpdate=true; cap.computeVertexNormals();
  });
}

function freeSurface(ctx, levels, color) {
  const rings=levels.map(([y,r])=>Array.from({length:48},(_,i)=>[r*Math.cos(i*TAU/48),y,r*Math.sin(i*TAU/48)]));
  liquidVolume(ctx,rings,color);
}

const platePatterns = new Map();

// All exchangers use the same normalized tube pitch. Triangulate the three
// contours once and keep separate normals for the faces, rim and bore walls.
function drilledPlate(window, rows) {
  if (platePatterns.has(window)) return platePatterns.get(window);
  const circle = (cy, cz, r, count) => Array.from({length:count}, (_, i) => {
    const a = i * TAU / count;
    return [cy + r * Math.cos(a), cz + r * Math.sin(a)];
  });
  const rim = circle(0, 0, .94, 72);
  const boundary = [];
  // The segmental cut passes between two tube rows.
  const cut = .517;
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    const da = window * a[0] - cut, db = window * b[0] - cut;
    if (da <= 0) boundary.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      boundary.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  const boreRadius = window ? .070 : .0664, loops = [boundary];
  for (const [y,z] of rows) {
    if (!window || window * y + boreRadius < cut) loops.push(circle(y, z, boreRadius, 12).reverse());
  }
  const planar = [], holes = [];
  for (const loop of loops) {
    if (planar.length) holes.push(planar.length / 2);
    for (const p of loop) planar.push(...p);
  }
  const face = earcut(planar, holes);
  const vertices = [], indices = [], n = planar.length / 2, halfThickness = window ? .016 : .041;
  for (const x of [-halfThickness, halfThickness]) {
    for (let i = 0; i < planar.length; i += 2) vertices.push(x, planar[i], planar[i + 1]);
  }
  for (let i = 0; i < face.length; i += 3) {
    const [a,b,c] = [face[i],face[i + 1],face[i + 2]];
    indices.push(a,c,b,n+a,n+b,n+c);
  }
  for (const loop of loops) {
    const start = vertices.length / 3;
    for (const [y,z] of loop) vertices.push(-halfThickness,y,z,halfThickness,y,z);
    for (let i = 0; i < loop.length; i++) {
      const a = start + 2*i, b = start + 2*((i+1)%loop.length);
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const pattern = {vertices, indices};
  platePatterns.set(window, pattern);
  return pattern;
}

// The tubes and supporting plates share the same bore pattern. Openings in
// alternate baffles leave the shell stream a continuous passage.
function exchanger(ctx, half, radius, axisY, ports, compact) {
  const {mesh, material, shape, path, point:p} = ctx;
  const metal=material(0xb8c5c8), plate=material(0x839ca3);
  const bore=radius*.066, rows=[], vertices=[], faces=[];
  for (let iy=-3; iy<=3; iy++) for(let iz=-3; iz<=3; iz++) {
    const y=iy*radius*.207, z=(iz+(Math.abs(iy)%2)*.5)*radius*.234;
    if (Math.hypot(y,z)>radius*.74) continue;
    rows.push([iy*.207,(iz+(Math.abs(iy)%2)*.5)*.234]);
    // Open tube ends, including the wall thickness.
    const offset=vertices.length/3, sides=12;
    for (const [x,r] of [[-half*.89,bore],[half*.89,bore],[half*.89,bore*.72],[-half*.89,bore*.72]]) {
      for(let j=0;j<sides;j++) vertices.push(x,axisY+y+Math.cos(j*TAU/sides)*r,z+Math.sin(j*TAU/sides)*r);
    }
    for(let k=0;k<4;k++) for(let j=0;j<sides;j++){
      const a=offset+k*sides+j,b=offset+k*sides+(j+1)%sides;
      const c=offset+(k+1)%4*sides+j,d=offset+(k+1)%4*sides+(j+1)%sides;
      faces.push(a,b,c,b,d,c);
    }
  }
  mesh(shape(vertices,faces),metal,"换热管束");
  function plateGeometry(window) {
    const {vertices,indices}=drilledPlate(window,rows);
    const geometry=shape(vertices,indices);
    geometry.scale(radius,radius,radius);
    geometry.translate(0,axisY,0);
    return geometry;
  }
  const endPlate=plateGeometry(0), upper=plateGeometry(1), lower=plateGeometry(-1);
  for(const x of [-.86,.86]) mesh(endPlate,plate,"管板").position.x=half*x;
  for(const [i,x] of [-.53,-.18,.18,.53].entries()) mesh(i%2?lower:upper,plate,"弓形折流板").position.x=half*x;
  const inlet=ports.feed || p(-half,axisY), outlet=ports.product || p(half,axisY);
  path([inlet,p(-half*.86,axisY),p(half*.86,axisY),outlet],0,"管程",4,bore*.43);
  // On E-201 the two shell nozzles end at 3.25 m in the GLB, above the barrel.
  const nozzleTop=compact?3.25:axisY+radius*1.08;
  const shellIn=ports.coolant || p(-half*.70,nozzleTop);
  const shellOut=ports.coolant_out || p(half*.70,nozzleTop);
  const direction=shellIn.x<=shellOut.x?1:-1;
  const cross=[[-.72,.82,-.34],[-.53,.66,-.59],[-.36,0,-.88],[-.18,-.66,-.59],[0,0,-.88],
    [.18,.66,-.59],[.36,0,-.88],[.53,-.66,-.59],[.65,0,-.88],[.72,.82,-.34]]
    .map(([x,y,z])=>p(x*half,axisY+y*radius,z*radius));
  const interior=direction===1?cross:cross.reverse();
  if(compact){
    interior.unshift(p(shellIn.x,axisY+radius*.97,shellIn.z));
    interior.push(p(shellOut.x,axisY+radius*.97,shellOut.z));
  }
  path([shellIn,...interior,shellOut],1,"壳程",5,bore*.50);
}

export function buildInternals(T, entry, report, plane) {
  const layout=entry.layout, profile=sectionProfile(entry.tag,layout?.kind);
  const group=new T.Group(), materials=new Map(), geometries=new Set(), particles=[], caps=[];
  const up=new T.Vector3(0,1,0), sample=new T.Vector3(), direction=new T.Vector3();
  let rotor=null, axis="y", elapsed=0, lastNX=NaN, lastNZ=NaN, lastDistance=NaN, rotorName="";
  group.name="Device_section_illustration"; group.userData.equipment_tag=entry.tag;
  group.userData.sectionProfile=profile?.key || "shell";
  const [x,zPlan]=layout?.center || [0,0];
  group.position.set(x,0,-zPlan);
  const point=(dx,y,dz=0)=>new T.Vector3(dx,y,dz);
  function material(color,opacity=1,metal=true) {
    const key=[color,opacity,metal].join("/");
    if(!materials.has(key)) materials.set(key,new T.MeshStandardMaterial({color,metalness:metal?.53:.02,
      roughness:metal?.39:.52,transparent:opacity<1,opacity,depthWrite:opacity===1,side:T.DoubleSide,clippingPlanes:[plane]}));
    return materials.get(key);
  }
  function shape(vertices,indices) {
    const geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(vertices,3)); geo.setIndex(indices); geo.computeVertexNormals();
    return geo;
  }
  function mesh(geometry,paint,name,parent=group,component="interior") {
    geometries.add(geometry);
    const node=new T.Mesh(geometry,paint);
    node.name=name; node.userData.equipment_tag=entry.tag; node.userData.component=component;
    parent.add(node); return node;
  }
  function rod(a,b,r,paint,name,parent=group,component="interior") {
    const v=b.clone().sub(a), length=v.length();
    const item=mesh(new T.CylinderGeometry(r,r,length,16),paint,name,parent,component);
    item.position.copy(a).lerp(b,.5); item.quaternion.setFromUnitVectors(up,v.normalize()); return item;
  }
  function path(points,color,name,count=4,width=.045,closed=false) {
    // Ignore coincident points at flange centres.
    const clean=points.filter((p,i)=>!i || p.distanceToSquared(points[i-1])>1e-7);
    if(clean.length<2)return;
    const curve=new T.CatmullRomCurve3(clean,closed,"centripetal");
    const paint=material(sectionColors[color],.78,false);
    mesh(new T.TubeGeometry(curve,Math.max(18,clean.length*5),width,8,closed),paint,name,group,"flow");
    const arrow=new T.ConeGeometry(width*2.3,width*6,10), arrowPaint=material(sectionColors[color],1,false);
    for(let i=0;i<count;i++) {
      const marker=mesh(arrow,arrowPaint,name+" · 流向",group,"flow");
      particles.push({marker,curve,offset:(i+.5)/count});
    }
  }
  const ports={};
  for(const [id,v] of Object.entries(report.equipment_ports?.[entry.tag] || {}))
    ports[id]=point(v[0]-x,v[2],-v[1]+zPlan);
  const spherical=profile?.key==="spherical_pressure_tank";
  // Each sphere footing follows its own post. Continuous foundations stay intact.
  if (spherical) {
    for (const surface of entry.inspectionMeshes || entry.meshes || []) {
      for (const paint of Array.isArray(surface.material) ? surface.material : [surface.material]) {
        if (paint.name==="V6 aged concrete plinth" && sectionSources.has(paint))
          paint.clippingPlanes=[...paint.clippingPlanes,plane];
      }
    }
  }
  const ctx={T,mesh,rod,path,shape,point,material,caps,spherical};
  const steel=()=>material(0xb9c6c9), dark=()=>material(0x728a91);
  function build() {
    const {tag}=entry, key=profile.key, [w,d]=layout.size, [blue,gold]=sectionColors;
    const surfaces = entry.inspectionMeshes || entry.meshes || [];
    const localPath = points => points.map(([px,py,pz])=>point(px-x,py,pz+zPlan));
    const floor=layout.bottom_m || 0, top=layout.top_m;
    if(key==="crusher" || key==="material_chute"){
      const route=surfaces.find(m=>m.geometry?.userData?.handlingPath)?.geometry.userData.handlingPath;
      if(route)path(localPath(route),0,"固料通过料斗与出料槽",3,.044);
      else if(key==="crusher")path([point(0,4.15),point(0,3.22),point(0,2.73),point(0,2.50,.58),point(0,2.48,1.80)],0,"固料通过料斗与出料槽",5,.064);
      return;
    }
    if(key==="belt_conveyor"){
      const loops=surfaces.map(m=>m.geometry?.userData?.beltLoop).filter(Boolean);
      if(loops.length){
        for(const loop of loops){
          path(localPath(loop.carry),0,"承载带输送方向",Math.max(2,Math.round(loop.length/20)),.065);
          if(loop.discharge?.length)path(localPath(loop.discharge),1,"转运落料",2,.042);
        }
        return;
      }
      for(const run of beltRuns[tag]){
        const points=run.map(([px,py,pz])=>point(px-x,py+.09,pz+zPlan));
        path(points,0,"承载带输送方向",Math.max(2,Math.round(points[0].distanceTo(points[1])/10)),.095);
      }
      return;
    }
    if(key==="conveyor_transfer"){
      const chute=surfaces.find(m=>m.geometry?.userData?.transferPath);
      if(chute)path(localPath(chute.geometry.userData.transferPath),0,"转运落料",3,.047);
      return;
    }
    if(key==="equalization_basin"||key==="aeration_basin"){
      const halfX=key==="aeration_basin"?17.05:12.55, halfZ=16.54;
      const bodies=entry.inspectionMeshes || entry.meshes || [];
      const surface=bodies.find(body=>body.geometry?.userData?.basinSection)?.geometry.userData.basinSection;
      const cells=surface?.cells || [[-halfX,halfX,-halfZ,halfZ]];
      for(const [west,east,north,south] of cells){
        const rings=[surface?.floor ?? .62,surface?.level ?? 2.36].map(y=>
          [[east,y,south],[west,y,south],[west,y,north],[east,y,north]]);
        liquidVolume(ctx,rings,blue,"池内水",!!surface);
      }
      if(key==="aeration_basin"){
        // Keep the cutaway readable by sampling emitter positions across all three cells.
        const outlets=surface?.diffusers, sites=[];
        if(outlets?.length){
          const count=Math.min(9,outlets.length);
          for(let i=0;i<count;i++)sites.push(point(...outlets[Math.floor((i+.5)*outlets.length/count)]));
        }
        const v=new T.Vector3();
        for(const body of outlets?.length?[]:bodies){
          if(![body.material].flat().some(m=>m?.name==="V62 air header blue grey"))continue;
          const pos=body.geometry.attributes.position;
          for(let i=0;i<pos.count&&sites.length<7;i++){
            v.fromBufferAttribute(pos,i).applyMatrix4(body.matrixWorld);v.x-=x;v.z+=zPlan;
            if(v.y<.80||v.y>1.35||Math.abs(v.x)>halfX-.5||Math.abs(v.z)>halfZ-.5||sites.some(p=>p.distanceTo(v)<3))continue;
            sites.push(v.clone());
          }
        }
        const geometry=sites.length?new T.SphereGeometry(.067,8,6):null;
        for(const origin of sites){
          const top=origin.clone();top.y=surface?.level ?? 2.38;
          const curve=new T.CatmullRomCurve3([origin,top]);
          for(let j=0;j<4;j++){
            const marker=mesh(geometry,material(0xd4ece8,.78,false),"曝气气泡",group,"flow");
            particles.push({marker,curve,offset:(j+.5)/4});
          }
        }
      }
      return;
    }
    if(key==="dry_hopper") {
      const section=surfaces.find(m=>m.geometry?.userData?.binSection)?.geometry.userData.binSection;
      const rings=(section?.rings || [[4.65,.34,0],[6.30,1.54,0],[6.94,1.54,0],[7.53,.015,0]])
        .map(([y,r,cx])=>Array.from({length:48},(_,i)=>[cx+r*Math.cos(i*TAU/48),y,r*Math.sin(i*TAU/48)]));
      liquidVolume(ctx,rings,gold,"散料");
      const feed=section?.feed || [[0,8.5,0],[0,8,0],[0,7.56,0]];
      path(feed.map(p=>point(...p)),0,"重力落料",3,.045);
      return;
    }
    if(key==="heat_exchanger" || key==="horizontal_receiver") {
      const compact=tag==="E-201", cy=ports.feed?.y ?? top*.54;
      const half=compact?2:Math.max(.45,(w-1.3)/2), r=compact?.49:Math.max(.24,(d-1)/2)*.97;
      if(key==="heat_exchanger") { exchanger(ctx,half,r,cy,ports,compact); return; }
      // A horizontal cylinder with dished ends. One flat liquid surface spans both heads.
      const barrel=half*.84, head=half-barrel;
      const rings=Array.from({length:17},(_,k)=>{
        const dy=r*(-.996+.90*k/16), cross=Math.sqrt(Math.max(0,r*r-dy*dy));
        return Array.from({length:50},(_,i)=>{
          const side=i<25?1:-1, t=(i%25)/24*Math.PI;
          return [side*(barrel+head*cross/r*Math.sin(t)),cy+dy,side*cross*Math.cos(t)];
        });
      });
      liquidVolume(ctx,rings,blue); return;
    }
    if(key==="filter") {
      const measured=surfaces.find(m=>m.geometry?.userData?.filterSection)?.geometry.userData.filterSection;
      const y=measured?.bottom ?? floor+.9, h=(measured?.top ?? y+2.1)-y, r=.58, radius=measured?.radius ?? .32;
      const vertices=[],faces=[],count=64;
      for(let i=0;i<count;i++){
        const a=i*TAU/count,rr=radius*(i%2?.87:1);
        vertices.push(rr*Math.cos(a),y+h*.12,rr*Math.sin(a),rr*Math.cos(a),y+h*.82,rr*Math.sin(a));
        const k=2*i,next=2*((i+1)%count);faces.push(k,k+1,next,next,k+1,next+1);
      }
      mesh(shape(vertices,faces),material(0xaebac0,.84),"折叠滤元");
      for(let i=0;i<10;i++) {
        const angle=i*TAU/10, px=(radius+.009)*Math.cos(angle),pz=(radius+.009)*Math.sin(angle);
        rod(point(px,y+h*.13,pz),point(px,y+h*.81,pz),.012,dark(),"滤元支撑");
      }
      for(const t of [.16,.37,.58,.79]) {
        const ring=mesh(new T.CylinderGeometry(radius+.02,radius+.02,.034,40,1,true),steel(),"支撑环");
        ring.position.y=y+h*t;
      }
      path([ports.feed||point(-r,y+h*.75),point(-r*.82,y+h*.66,-.05),point(-.34,y+h*.50,-.05)],0,"滤前流道",3,.026);
      path([point(-.33,y+h*.50,-.05),point(-.09,y+h*.47,-.05),point(0,y+.1),ports.product||point(r,y+.1)],1,"滤后汇流",4,.024);
      return;
    }
    if(key==="pump") {
      const casing=(entry.meshes || entry.inspectionMeshes || []).find(m=>m.geometry?.userData?.pumpSection);
      const drive=casing?.geometry.userData.pumpSection;
      const cx=drive?.axisX ?? (ports.feed?ports.feed.x+.90:-1.25);
      const cy=drive?floor+drive.axisHeight:(ports.feed?.y ?? floor+1), r=drive?.radius ?? .33;
      rotor=new T.Group(); rotor.position.set(cx,cy,0); group.add(rotor); axis="x"; rotorName="泵轴与叶轮";
      const disk=mesh(new T.CylinderGeometry(r,r,.045,44),steel(),"叶轮后盖板",rotor,"rotor");
      disk.rotation.z=Math.PI/2; disk.position.x=.07;
      rod(point(-.02,0),point(drive?.shaftEnd ?? 1.04,0),.063,steel(),"水平泵轴",rotor,"rotor");
      for(let i=0;i<7;i++) {
        const xyz=[],idx=[];
        for(let j=0;j<=10;j++) {
          const t=j/10,angle=i*TAU/7+t*.62,rad=r*(.23+t*.72);
          xyz.push(-.075,rad*Math.cos(angle),rad*Math.sin(angle),.05,rad*Math.cos(angle),rad*Math.sin(angle));
          if(j) {const a=(j-1)*2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}
        }
        mesh(shape(xyz,idx),steel(),"弯曲叶片",rotor,"rotor");
      }
      path([ports.feed||point(cx-.9,cy),point(cx-.30,cy),point(cx-.08,cy)],0,"轴向吸入",3,.034);
      path([point(cx-.06,cy,-.07),point(cx-.055,cy+.11,-.22),point(cx,cy+.31,-.14),point(cx,cy+.49),point(cx,cy+.95),ports.product||point(cx-1,cy+1)],1,"径向排出",4,.031);
      return;
    }
    if(key==="air_cooler") {
      const bundle=(entry.meshes || entry.inspectionMeshes || []).find(m=>m.geometry?.userData?.airCoolerSection);
      const section=bundle?.geometry.userData.airCoolerSection;
      if(section) {
        const pass=section.tubePass.map(p=>point(...p));
        path([ports.feed||pass[0],...pass,ports.product||pass.at(-1)],0,"管内流动",5,.043);
        for(const [x,z] of section.drafts)
          path(section.draftLevels.map(y=>point(x,y,z)),1,"穿过管排的空气",3,.11);
        return;
      }
      const cy=ports.feed?.y ?? top*.86, span=w*.43, depth=d*.4;
      for(let i=-4;i<=4;i++) rod(point(-span,cy,i*depth/5),point(span,cy,i*depth/5),.085,steel(),"换热管排");
      for(const side of [-1,1]) rod(point(side*span,cy,-depth*.83),point(side*span,cy,depth*.83),.19,dark(),"管排集管");
      path([ports.feed||point(-span,cy),point(-span*.87,cy,-.1),point(span*.87,cy,-.1),ports.product||point(span,cy)],0,"管内流动",5,.10);
      for(const dx of [-w*.23,w*.23])path([point(dx,cy-2.7,-d*.17),point(dx,cy,-d*.17),point(dx,top+.1,-d*.17)],1,"穿过管排的空气",3,.115);
      return;
    }
    if(key==="spherical_pressure_tank") {
      const r=(report.tanks?.find(t=>t.tag===tag)?.radius || (w-2)/2)*.985, cy=ports.feed?.y ?? r+6;
      const levels=Array.from({length:23},(_,i)=>{const v=-.999+i/22*.999;return [cy+r*v,r*Math.sqrt(1-v*v)]});
      freeSurface(ctx,levels,blue); return;
    }
    const kettle=layout.kind==="agitated_kettle", atmospheric=layout.kind==="atmospheric_tank";
    const r=kettle?(w-1)*.48:atmospheric?(tag==="TK-301"||tag==="TK-302"?2.21:(w-3)*.49):Math.max(.24,(w-1.15)*.47);
    const base=kettle?2.15:atmospheric?floor+.55:Math.max(floor+1.45,layout.kind==="fractionation_column"?top*.067:0);
    const h=kettle?(shellHeights[tag]||top-base-2):atmospheric?(soapBodiesTank(tag)?6:top-base-2.6):Math.max(1,top-base-1.50);
    function fill(lo,hi,color) {
      const wetRadius=kettle?(w-1)*.5*.985:r*.98;
      const levels=[];
      if(kettle && lo===0){
        // The lower head has six 15-degree intervals, with its pole at 1.50 m.
        // Keep the liquid just inside the exported metal at every interval.
        for(let i=0;i<6;i++){
          const a=Math.max(.012,i*Math.PI/12);
          levels.push([base-.638*Math.cos(a),wetRadius*Math.sin(a)]);
        }
      }
      levels.push([base+h*lo,wetRadius],[base+h*hi,wetRadius]);
      freeSurface(ctx,levels,color);
    }
    if(key==="separator") { fill(0,.37,blue); fill(.371,.63,gold); return; }
    if(key==="fractionation_column") {
      fill(0,.09,blue);
      const tiers=6, rz=r*.88, pts=[], indices=[], cells=44;
      const gasX=-r*.12, gasZ=-r*.39;
      for(let j=0;j<=cells;j++)for(let k=0;k<=cells;k++)pts.push((2*j/cells-1)*rz,0,(2*k/cells-1)*rz);
      for(let j=0;j<cells;j++)for(let k=0;k<cells;k++){
        const dx=(2*(j+.5)/cells-1)*rz,dz=(2*(k+.5)/cells-1)*rz;
        const pitch=rz*.28;
        const nearestX=dx-Math.round(dx/pitch)*pitch, nearestZ=dz-Math.round(dz/pitch)*pitch;
        if(dx>rz*.60 || Math.hypot(dx,dz)>rz || Math.hypot(nearestX,nearestZ)<rz*.056 ||
          Math.hypot(Math.abs(dx)-Math.abs(gasX),dz-gasZ)<r*.085)continue;
        const a=j*(cells+1)+k;indices.push(a,a+1,a+cells+1,a+1,a+cells+2,a+cells+1);
      }
      const tray=shape(pts,indices);
      for(let i=0;i<tiers;i++){
        const side=i%2?1:-1, y=base+h*(.17+.132*i);
        const deck=mesh(tray,dark(),"示例筛孔塔板");deck.scale.x=side;deck.position.y=y;
        const weir=mesh(new T.BoxGeometry(r*.035,Math.min(.19,h*.018),r*1.34),steel(),"溢流堰");
        weir.position.set(side*rz*.60,y+Math.min(.095,h*.009),0);
      }
      const descent=[];
      for(let i=tiers-1;i>=0;i--){
        const sign=i%2?1:-1, yt=base+h*(.17+.132*i);
        descent.push(point(-sign*r*.57,yt+h*.011,-r*.17),point(sign*r*.67,yt+h*.009,-r*.17),point(sign*r*.70,yt-h*.045,-r*.17));
      }
      path(descent,0,"逐层溢流",7,r*.025);
      path([point(-r*.12,base+h*.12,-r*.39),point(-r*.12,base+h*.92,-r*.39)],1,"上升气相示意",6,r*.030);
      return;
    }
    if(key==="caustic_wash" || key==="water_wash") {
      fill(0,.26,blue);
      const contact=mesh(new T.CylinderGeometry(r*.83,r*.83,h*.39,44,1,true),material(gold,.13,false),"示意接触区");
      contact.position.y=base+h*.49;
      if(ports.feed && ports.product) path([ports.feed,point(-r*.62,ports.feed.y,-r*.1),point(0,base+h*.38,-r*.24),point(r*.62,ports.product.y,-r*.10),ports.product],0,"工艺物料示意",5,r*.034);
      return;
    }
    fill(0,key==="agitated_kettle"?.65:.48,blue);
    if(key!=="agitated_kettle")return;
    rotor=new T.Group(); group.add(rotor); rotorName="搅拌轴与桨叶";
    const lid=(entry.meshes || entry.inspectionMeshes || []).find(m=>m.geometry?.userData?.mixerDrive);
    const drive=lid?.geometry.userData.mixerDrive;
    rod(point(0,base+h*.16),point(0,drive?.shaftTop ?? base+h+r*.39),drive?.shaftRadius ?? r*.049,steel(),"搅拌轴",rotor,"rotor");
    for(const level of [.27,.51]) {
      const hub=mesh(new T.CylinderGeometry(r*.13,r*.13,h*.055,20),dark(),"桨毂",rotor,"rotor");
      hub.position.y=base+h*level;
      for(let i=0;i<4;i++) {
        const carrier=new T.Group(); carrier.position.y=hub.position.y; carrier.rotation.y=i*TAU/4; rotor.add(carrier);
        const blade=mesh(new T.BoxGeometry(r*.62,r*.055,r*.21),steel(),"斜叶桨",carrier,"rotor");
        blade.position.x=r*.36; blade.rotation.x=.58;
      }
    }
    for(let i=0;i<4;i++) {
      const a=i*TAU/4+.37;
      const b=mesh(new T.BoxGeometry(r*.13,h*.68,r*.033),dark(),"示意挡板");
      b.position.set(Math.cos(a)*r*.88,base+h*.45,Math.sin(a)*r*.88); b.rotation.y=-a;
    }
    const loop=[[.15,.54],[.52,.39],[.73,.28],[.85,.33],[.82,.54],[.67,.60],[.35,.60]].map(([dx,lev])=>point(-dx*r,base+h*lev,-r*.17));
    path(loop,1,"液下循环示意",5,r*.028,true);
  }
  function addPortMarkers() {
    const minimum=Math.min(...layout.size), paint=material(0x9ab2bb), vertices=[], faces=[];
    const major=Math.max(.09,Math.min(.29,minimum*.056)),minor=major*.105;
    for(let i=0;i<32;i++)for(let j=0;j<6;j++){
      const a=i*TAU/32,b=j*TAU/6,radius=major+minor*Math.cos(b);
      vertices.push(Math.cos(a)*radius,minor*Math.sin(b),Math.sin(a)*radius);
      const p=i*6+j,q=i*6+(j+1)%6,s=((i+1)%32)*6+j,t=((i+1)%32)*6+(j+1)%6;
      faces.push(p,q,s,q,t,s);
    }
    const geometry=shape(vertices,faces);
    for(const [key,location] of Object.entries(ports)){
      const marker=mesh(geometry,paint,portName(key),group,"ports");
      marker.position.copy(location);
      const normal=key==="top"||key.startsWith("coolant")?up:point(location.x,0,location.z);
      if(normal.lengthSq()>0)marker.quaternion.setFromUnitVectors(up,normal.clone().normalize());
    }
  }
  function syncCut() {
    if(!caps.length)return;
    const {x:nx,z:nz}=plane.normal, dist=plane.constant+nx*x-nz*zPlan;
    if(nx===lastNX&&nz===lastNZ&&dist===lastDistance)return;
    lastNX=nx;lastNZ=nz;lastDistance=dist;
    for(const cap of caps)cap(nx,nz,dist);
  }
  function tick(delta) {
    elapsed+=delta;
    if(rotor)rotor.rotation[axis]=elapsed*(axis==="x"?2.2:.76);
    for(const {marker,curve,offset} of particles) {
      const t=(elapsed*.10+offset)%1;
      curve.getPointAt(t,sample); marker.position.copy(sample);
      curve.getTangentAt(t,direction); marker.quaternion.setFromUnitVectors(up,direction.normalize());
    }
    syncCut();
  }
  if(profile)build();
  if(layout&&Object.keys(ports).length)addPortMarkers();
  tick(0); group.updateMatrixWorld(true);
  return {group,rotor,rotorName,particles,profile,portLabels:Object.keys(ports).map(key=>portName(key)),syncCut,tick,get elapsed(){return elapsed;},
    dispose(){for(const g of geometries)g.dispose();for(const m of materials.values())m.dispose();group.clear();}};
}
function soapBodiesTank(tag) {return tag==="TK-301" || tag==="TK-302";}


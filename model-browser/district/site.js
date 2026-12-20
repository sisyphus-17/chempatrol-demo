import {treeSite,buildDistrict} from './district.js';
import {createActorParts} from './actors.js';

export async function buildPark(T,root,renderer,grass,checkpoint) {
  const outside=new T.Group();
  outside.name='Industrial park setting';
  outside.userData.buildPhase='parkRoad';
  let parent=outside;
  function zone(phase,name,build) {
    const group=new T.Group();
    group.name=name;group.userData.buildPhase=phase;parent.add(group);
    const previous=parent;parent=group;
    try { build(group); } finally { parent=previous; }
    return group;
  }
  // Continue after the offline turf bake to keep the planted rows in their surveyed positions.
  let seed=2551509183;
  function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const range=(a,b)=>a+(b-a)*random();
  const mats=new Map();
  function finish(color,metalness=.0) {
    if(!mats.has(color))mats.set(color,new T.MeshStandardMaterial({color,metalness,roughness:metalness ? .68 : .96}));
    return mats.get(color);
  }
  function object(geo,material) {
    const mesh=new T.Mesh(geo,material);
    mesh.receiveShadow=true;
    parent.add(mesh);
    return mesh;
  }
  const primitives={box:new T.BoxGeometry(1,1,1),pole:new T.CylinderGeometry(.86,1,1,8)};
  const bucket=new Map(), scratch=new T.Object3D();
  function place(geometry,material,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0) {
    const id=parent.uuid+' '+geometry.uuid+' '+material.uuid;
    if(!bucket.has(id))bucket.set(id,{parent,geometry,material,matrices:[]});
    scratch.position.set(x,y,z);scratch.scale.set(sx,sy,sz);scratch.rotation.set(rx,ry,rz,'YXZ');scratch.updateMatrix();
    bucket.get(id).matrices.push(scratch.matrix.clone());
  }
  function box(x,y,z,w,h,d,mat,rx=0,ry=0,rz=0){place(primitives.box,mat,x,y,z,w,h,d,rx,ry,rz)}
  function pole(x,y,z,rad,h,mat,rx=0,ry=0,rz=0){place(primitives.pole,mat,x,y,z,rad,h,rad,rx,ry,rz)}
  const ground=object(new T.PlaneGeometry(1860,1860),new T.MeshStandardMaterial({map:grass,roughness:1}));
  ground.name='Park terrain';ground.userData.buildPhase='base';
  ground.rotation.x=-Math.PI/2;ground.position.y=-.455;
  function matTexture(base,grain) {
    const n=96,buf=new Uint8Array(n*n*4);
    for(let i=0;i<buf.length;i+=4){const v=range(-grain,grain);for(let k=0;k<3;k++)buf[i+k]=Math.max(0,base[k]+v);buf[i+3]=255}
    const map=new T.DataTexture(buf,n,n);
    map.wrapS=map.wrapT=1000;map.colorSpace='srgb';map.magFilter=1006;map.minFilter=1008;
    map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true;
    return new T.MeshStandardMaterial({map,roughness:.98,metalness:.01});
  }
  await checkpoint();
  const asphalt=matTexture([67,70,71],11),minor=matTexture([78,79,76],9);
  const apron=matTexture([126,126,118],9),shoulder=matTexture([123,121,102],13);
  const curb=finish('#96978c'),walk=matTexture([141,137,123],9);
  const offwhite=finish('#c1bfa8'),yellow=finish('#b9a46f'),baseY=-.39;
  function polygon(vertices,uvPerM,material,indices){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(new Float32Array(vertices.flat()),3));
    geo.setAttribute('uv',new T.BufferAttribute(new Float32Array(vertices.flatMap(([x,y,z])=>[x/uvPerM,z/uvPerM])),2));
    geo.setIndex(indices);
    geo.computeVertexNormals();return object(geo,material)
  }
  // Each polyline is sampled on the same plane and has continuous camber-free junctions.
  function roadLine(control) {
    const rows=[];let length=0;
    for(let i=0;i<control.length-1;i++){
      const a=control[Math.max(0,i-1)],b=control[i],c=control[i+1],d=control[Math.min(control.length-1,i+2)];
      const steps=Math.max(2,Math.ceil(Math.hypot(c[0]-b[0],c[1]-b[1])/4));
      for(let j=0;j<=steps;j++){
        if(i&&j===0)continue;
        const t=j/steps, t2=t*t,t3=t2*t;
        const val=k=>.5*((2*b[k])+(-a[k]+c[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t2+(-a[k]+3*b[k]-3*c[k]+d[k])*t3);
        const x=val(0),z=val(1);
        if(rows.length)length+=Math.hypot(x-rows.at(-1).x,z-rows.at(-1).z);
        rows.push({x,z,s:length})
      }
    }
    for(let i=0;i<rows.length;i++){const a=rows[Math.max(i-1,0)],b=rows[Math.min(i+1,rows.length-1)],dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz);rows[i].nx=-dz/l;rows[i].nz=dx/l}
    return rows;
  }
  function ribbon(rows,w,offset,y,mat,allow=()=>true){
    const v=[],idx=[];
    rows.forEach((r,i)=>{
      for(const edge of [offset+w/2,offset-w/2])v.push([r.x+r.nx*edge,y,r.z+r.nz*edge]);
      if(i&&allow((r.x+rows[i-1].x)/2,(r.z+rows[i-1].z)/2,(r.s+rows[i-1].s)/2)){
        const a=2*i-2;idx.push(a,a+2,a+1,a+1,a+2,a+3)
      }
    });return polygon(v,5,mat,idx)
  }
  const frontage=roadLine([[-900,123],[-505,172],[-335,196],[-230,205],[-110,205],[40,205],[200,205],[305,201],[471,177],[810,133]]);
  const side=roadLine([[-302,199],[-302,148],[-301,41],[-305,-91],[-315,-211],[-316,-302],[-332,-426],[-345,-462]]);
  const back=roadLine([[-730,-270],[-512,-283],[-316,-302],[-110,-306],[96,-302],[275,-300],[533,-326],[840,-310]]);
  const busOpen=x=>x < -126 || x > -34;
  const frontGap=x=>Math.abs(x+300)>13&&(x< -23||x>27);
  const backGap=x=>Math.abs(x+316)>12&&Math.abs(x+271)>10&&Math.abs(x-258)>11&&Math.abs(x-16)>4.0&&Math.abs(x-57)>7&&Math.abs(x-105)>7&&Math.abs(x-157)>7;
  ribbon(frontage,18.2,0,baseY,shoulder);ribbon(side,11.4,0,baseY,shoulder);ribbon(back,12,0,baseY,shoulder);
  ribbon(frontage,13.0,0,-.25,asphalt);ribbon(side,8.8,0,-.23,minor);ribbon(back,9.6,0,-.22,minor);
  for(const sign of [-1,1]){
    ribbon(frontage,.18,sign*5.9,-.19,offwhite,(x,z)=>sign>0||(frontGap(x)&&busOpen(x)));
    ribbon(back,.14,sign*4,-.18,offwhite,(x)=>backGap(x));
  }
  ribbon(frontage,.20,0,-.18,yellow,(x,z,s)=>s%13<5&&frontGap(x));
  ribbon(back,.14,0,-.14,yellow,(x,z,s)=>s%14<5&&backGap(x));
  ribbon(side,.16,0,-.14,yellow,(x,z,s)=>s%15<5&&Math.abs(z+302)>10&&z<192);
  ribbon(frontage,3.05,-8.38,-.30,walk,x=>frontGap(x)&&busOpen(x));ribbon(frontage,.37,-6.75,-.17,curb,x=>frontGap(x)&&busOpen(x));
  await checkpoint();
  // A short flared approach splits around the existing gatehouse.
  function pavingLoop(points,y,mat){
    const v=points.map(([x,z])=>[x,typeof y==='function'?y(z):y,z]);
    const ix=[];for(let i=1;i<v.length-1;i++)ix.push(0,i+1,i);
    const area=points.reduce((s,a,i)=>{const b=points[(i+1)%points.length];return s+a[0]*b[1]-b[0]*a[1]},0);
    if(area<0)ix.reverse();return polygon(v,4,mat,ix)
  }
  function gateGrade(z){return .075-.295*Math.max(0,Math.min(1,(z-177)/22))}
  pavingLoop([[-16,179],[19.3,179],[19.3,190],[21.6,195.4],[27,199],[-24,199],[-18.4,195.4],[-16,191]],gateGrade,minor);
  pavingLoop([[-16,161],[-9.8,161],[-9.8,180],[-16,180]],gateGrade,minor);
  pavingLoop([[9.8,161],[18.6,161],[19.3,180],[9.8,180]],gateGrade,minor);
  for(const [xa,xb] of [[-15.6,-11],[11.2,17.6]]){
    box((xa+xb)/2,gateGrade(193)+.025,193,xb-xa,.025,.28,offwhite)
  }
  // Simple metal-sided sheds in the distance, with aprons leading to their service street.
  const wall=finish('#898e89'),roof=finish('#75817e',.22),roof2=finish('#798588',.23),concrete=finish('#89877c'),
    trim=finish('#8b9290',.34),glazing=finish('#566568',.18),doors=finish('#686f6d'),seams=finish('#707b79',.22);
  function shed(cx,cz,w,d,h,roofing,drive){
    const floor=-.31,front=cz+d/2,raise=2.7,half=d/2,angle=Math.atan2(raise,half);
    box(cx,-.24,cz+7,w+18,.28,d+30,concrete);
    box(cx,floor+h/2,cz,w,h,d,wall);
    box(cx,floor+.30,cz,w+.45,.7,d+.45,concrete);
    for(const sign of [-1,1]) {
      box(cx,floor+h+raise/2,cz+sign*half/2,w+1.9,.33,Math.hypot(half,raise)+.65,roofing,angle*sign);
    }
    for(const end of [-1,1]){
      const x=cx+end*w/2;
      const verts=[[x,floor+h,cz+end*half],[x,floor+h+raise,cz],[x,floor+h,cz-end*half]];
      const g=polygon(verts,5,wall,[0,2,1,0,1,2]);g.castShadow=true;
    }
    for(let x=cx-w/2+2.8;x<cx+w/2;x+=4.8){
      for(const sign of [-1,1])box(x,floor+h+raise/2+.18,cz+sign*half/2,.13,.12,Math.hypot(half,raise),seams,angle*sign);
    }
    for(let j=0;j<3;j++){
      const x=cx-w/2+11+j*(w-20)/3;
      box(x,floor+1.9,front+.14,6.3,3.8,.3,doors);box(x,floor+4.15,front+.84,7.5,.25,1.8,trim);
      for(let k=0;k<4;k++)box(x-2.2+k*1.45,floor+2.65,front+.31,1.1,.37,.06,glazing);
    }
    for(let x=cx-w*.37;x<cx+w*.42;x+=12)box(x,floor+h+raise*.43+.22,cz-half*.56,4.6,.14,2.2,trim,-angle);
    const neck=roadLine([[drive,front+9],[drive,front+15],[drive+2,front+25],[drive+2,-302]]);
    ribbon(neck,9.3,0,-.21,apron);
  }
  zone("parkBuildings","Western depot",()=>shed(-248,-356,82,37,6.9,roof,-272));
  zone("parkBuildings","Eastern depot",()=>shed(227,-387,99,44,8.0,roof2,257));
  await checkpoint();
  const trunk=finish('#575448'),crownColors=['#495b43','#536445','#596c4c','#4e6348','#647550'].map(c=>finish(c));
  const canopy=new T.SphereGeometry(1,14,10),p=canopy.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const a=1+.087*Math.sin(x*7+z*4)*Math.cos(y*5+.6)+.035*Math.sin(z*10-x*2);
    p.setXYZ(i,x*a,y*(a*.8+.2),z*a);
  }
  canopy.computeVertexNormals();canopy.userData.sway='crown';
  const softSpots=[],lowTufts=[];
  function contactSpots() {
    const n=48,rgba=new Uint8Array(n*n*4);
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const dx=(i+.5)/n*2-1,dy=(j+.5)/n*2-1, k=4*(j*n+i);
      const v=Math.max(0,1-dx*dx-dy*dy);
      rgba.set([65,69,56,Math.round(102*v*v)],k);
    }
    const map=new T.DataTexture(rgba,n,n);map.magFilter=1006;map.minFilter=1006;map.colorSpace='srgb';map.needsUpdate=true;
    const mat=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false});
    const o=new T.InstancedMesh(new T.PlaneGeometry(1,1),mat,softSpots.length);
    softSpots.forEach(([x,z,h],i)=>{
      scratch.position.set(x+h*.09,-.40,z-h*.07);scratch.rotation.set(-Math.PI/2,0,-.49);
      scratch.scale.set(h*1.16,h*.83,1);scratch.updateMatrix();o.setMatrixAt(i,scratch.matrix);
    });
    parent.add(o);
  }
  const detailed=[],treeRoads=[[frontage,14.6],[side,10.4],[back,10.8]];
  function nearTree(x,z,scale,source){[x,z]=treeSite(x,z,treeRoads);detailed.push({x,z,scale,source,angle:range(-3.1,3.1)});softSpots.push([x,z,scale*8.5])}
  for(const [x,z,s] of [[-228,188,.68],[-201,189,.7],[-154,188,.69],[-140,189,.65],[-83,188,.71],[-66,189,.66],[67,189,.67],[91,189,.68],[143,189,.79],[170,190,.64],[214,189,.75],[234,188,.6]]){
    nearTree(x,z,s,detailed.length%2?'Tree_001':'Tree_004');
  }
  for(let z=-153;z<=147;z+=range(20,39))nearTree(-263+range(-4,4),z,range(.72,.96),'Tree_004');
  for(let z=-144;z<=166;z+=range(22,39))nearTree(266+range(-4,5),z,range(.6,.91),'Tree_001');
  function plantInstances(){
    for(const name of [...new Set(detailed.map(q=>q.source))]){
      const original=root.getObjectByName(name);
      if(!original)continue;
      original.updateWorldMatrix(true,true);
      const list=[],min=new T.Vector3(Infinity,Infinity,Infinity),max=new T.Vector3(-Infinity,-Infinity,-Infinity);
      original.traverse(n=>{
        if(!n.isMesh)return;
        if(!n.geometry.boundingBox)n.geometry.computeBoundingBox();const b=n.geometry.boundingBox.clone().applyMatrix4(n.matrixWorld);min.min(b.min);max.max(b.max);list.push(n);
      });
      const mid=min.clone().add(max).multiplyScalar(.5);
      const move=scratch.matrix.clone().makeTranslation(-mid.x,-min.y,-mid.z);
      const entries=detailed.filter(v=>v.source===name);
      for(const n of list){
        const inst=new T.InstancedMesh(n.geometry,n.material,entries.length);
        for(const [i,e] of entries.entries()){
          scratch.position.set(e.x,-.45,e.z);scratch.rotation.set(0,e.angle,0);scratch.scale.setScalar(e.scale);scratch.updateMatrix();
          inst.setMatrixAt(i,scratch.matrix.clone().multiply(move).multiply(n.matrixWorld));
        }
        inst.castShadow=inst.receiveShadow=true;parent.add(inst);
      }
    }
  }

  function smallTree(x,z,h){
    [x,z]=treeSite(x,z,treeRoads);
    if(z>277 || z< -456 || (z> -190 && z<122 && Math.abs(x)>288))return;
    if(Math.hypot(x+315,z+223)<64 || (x>32 && x<177 && z> -404 && z< -374)){nearTree(x,z,h/9.3,Math.sin(x*z)>0?'Tree_004':'Tree_001');return}
    
    const y=-.44,w=h*range(.26,.40),tilt=range(-.12,.12),color=crownColors[Math.floor(random()*crownColors.length)];
    softSpots.push([x,z,h]);
    if(softSpots.length%4===0)lowTufts.push([x,z]);
    pole(x,y+h*.27,z,Math.max(.12,h*.029),h*.56,trunk,tilt);
    place(canopy,color,x,y+h*.69,z,w,h*.31,w*range(.91,1.13),range(-.2,.2),range(0,6),tilt);
    for(let j=0;j<3;j++){
      const a=range(0,6.28),r=range(.28,.72)*w;
      place(canopy,color,x+Math.cos(a)*r,y+h*range(.53,.68),z+Math.sin(a)*r,w*.68,h*.24,w*.63,tilt,a);
    }
  }
  function grove(cx,cz,rx,rz,count,minH,maxH) {
    for(let i=0;i<count;i++){
      const a=range(0,Math.PI*2),r=Math.sqrt(random());
      smallTree(cx+Math.cos(a)*r*rx,cz+Math.sin(a)*r*rz,range(minH,maxH));
    }
  }
  // Loose groups keep sight lines open between the original pipe racks and tank farm.
  zone("parkPlanting","Shelterbelts",()=>{
    for(const params of [[-270,-126,10,29,12,3.6,9],[-270,52,9,35,15,3.8,8.6],[273,-100,9,50,18,4.2,9.4],
      [272,69,11,34,13,3.6,8.8],[-171,-225,51,15,20,4.4,10.5],[-8,-243,58,12,15,4.6,9.4],[153,-220,28,14,13,5.1,9.0],
      [302,-215,38,23,21,4.8,12],[-455,-180,51,37,22,5.7,13],[-555,-198,38,47,26,5.5,12],
      [367,-439,113,29,35,5.2,13],[-170,-442,76,18,34,5.8,12],[-65,-540,88,37,35,6.0,13],[197,-541,86,38,34,6.0,12.3],
      [428,47,81,51,28,4.8,11],[-408,338,64,45,27,5.2,11],[154,347,105,45,30,4.2,9.8],[-540,-695,100,39,39,6,13]])grove(...params);
    for(let z=-245;z<=136;z+=range(25,44))smallTree(-318+range(-4,2),z,range(5.4,9.5));
    for(const [start,end,z0] of [[-294,-99,-403],[-41,88,-419],[133,319,-452],[338,520,-390],[-600,-375,-388]]){
      for(let x=start;x<end;x+=range(5,13)){
        smallTree(x+range(-3,3),z0+range(-4,5),range(5.6,11.8));
        if(random()>.32)smallTree(x+range(-3,4),z0+range(8,17),range(4.8,9.9));
      }
    }
    plantInstances();
    contactSpots();
    const bush=finish('#596744');
    for(const [tx,tz] of lowTufts)for(let j=0;j<4;j++){
      const x=tx+range(-4,4),z=tz+range(-3,3),s=range(.75,1.8);
      place(canopy,bush,x,-.38+s*.27,z,s*1.7,s*.54,s*1.32,0,range(-3,3));
    }
  });
  await checkpoint();
  const steel=finish('#8a9393',.56),lampBody=finish('#5d696b',.44),foundation=finish('#a5a397');
  outside.userData.lightFixtures = [];
  for(const x of [-241,-180,-135,-30,45,110,172,230]){
    const r=frontage.reduce((a,c)=>Math.abs(c.x-x)<Math.abs(a.x-x)?c:a);
    const z=r.z-9.5,h=7.5;
    box(x,-.15,z,.62,.62,.62,foundation);pole(x,-.37+h/2,z,.12,h,steel);
    pole(x,-.37+h+.34,z+.78,.07,1.84,steel,1.13);
    box(x,h+.36,z+1.66,.39,.18,.94,lampBody);
    outside.userData.lightFixtures.push([x, h+.21, z+1.66, baseY+.21]);
  }
  const api={T,outside,root,renderer,ground,zone,actors:createActorParts(T),roofs:new Map(),shutters:new Map(),scratch,box,pole,place,object,finish,roadLine,ribbon,pavingLoop,frontage,side,back,asphalt,apron,walk,curb,offwhite,yellow,canopy};
  await buildDistrict(api,checkpoint);
  await checkpoint();
  for(const {parent,geometry,material,matrices} of bucket.values()){
    const inst=new T.InstancedMesh(geometry,material,matrices.length);
    matrices.forEach((mat,i)=>inst.setMatrixAt(i,mat));
    inst.castShadow=inst.receiveShadow=true;parent.add(inst);
  }
  outside.updateMatrixWorld(true);
  return api;
}

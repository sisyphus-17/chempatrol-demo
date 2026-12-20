const grade=-.455;
const waterLevel=-1.46;
const extent=930;

export function channel(x) {
  const centre=-232+12.0*Math.sin((x+42)/81)-6.4*Math.sin((x-33)/46);
  const half=3.0+12.2*Math.exp(-((x+64)**2)/8350)+3.5*Math.exp(-((x-129)**2)/4250);
  return {centre,half};
}

// Most planting is hundreds of metres from a road. Reject whole road sections
// outside the tree's setback before projecting onto individual segments.
const roadSections=new WeakMap();
function nearestRoad(rows,x,z,clearance) {
  let sections=roadSections.get(rows);
  if(!sections){
    sections=[];
    for(let start=1;start<rows.length;start+=16){
      const end=Math.min(start+16,rows.length);
      let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
      for(let i=start-1;i<end;i++){
        const p=rows[i];x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);
        z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
      }
      sections.push({start,end,x0,x1,z0,z1});
    }
    roadSections.set(rows,sections);
  }
  let best=clearance*clearance,rx=x,rz=z;
  for(const {start,end,x0,x1,z0,z1} of sections){
    if(x<x0-clearance||x>x1+clearance||z<z0-clearance||z>z1+clearance)continue;
    for(let i=start;i<end;i++){
      const a=rows[i-1],b=rows[i],dx=b.x-a.x,dz=b.z-a.z;
      const t=Math.min(1,Math.max(0,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)));
      const xx=a.x+dx*t,zz=a.z+dz*t,d=(x-xx)**2+(z-zz)**2;
      if(d<best){best=d;rx=xx;rz=zz}
    }
  }
  return [rx,rz,Math.sqrt(best)];
}

export function treeSite(x,z,roads) {
  // Set existing planting back from the water, inspection path and hardstanding.
  if(x>-131&&x< -31 && z>182&&z<198) z=183+(Math.sin(x*1.4)+1)*.9;
  if(x>34&&x<179&&z> -374&&z< -303) z=-379-(Math.sin(x)+1)*3;
  if(x> -8&&x<22&&z> -298&&z< -235) x=-11-(1+Math.sin(z))*.95;
  for(let pass=0;pass<2;pass++){
    for(const [rows,clear] of roads){
      const [rx,rz,d]=nearestRoad(rows,x,z,clear);
      if(d>=clear)continue;
      const scale=(clear+.8)/(d||1);
      if(d>.001){x=rx+(x-rx)*scale;z=rz+(z-rz)*scale}else{x=rx+clear+1}
    }
    if(Math.abs(x+315)<18&&Math.abs(z+223)<21)x=-315+(x>=-315?1:-1)*(22+2*Math.abs(Math.sin(z)));
    const {centre,half}=channel(x),distance=z-centre;
    if(Math.abs(distance)<half+10)z=centre+(distance>=0?1:-1)*(half+10.5+2.4*(1+Math.sin(x*1.13)));
  }
  return [x,z];
}
export function roadCoordinate(rows,value,axis) {
  const index=rows.findIndex((p,i)=>i>0 && (rows[i-1][axis]-value)*(p[axis]-value)<=0);
  if(index<1)throw Error('Position outside the road alignment');
  const a=rows[index-1],b=rows[index],t=(value-a[axis])/(b[axis]-a[axis]);
  return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};
}

export function addDrainage(api) {
  const {T,object,finish,place,box,pole,ribbon,roadLine}=api;
  let seed=9361;
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const ground=api.ground;
  // Carve the same surface the grass uses, including the channel bed and curved banks.
  const groundPos=[],groundUv=[],groundColours=[],groundIx=[],wetPos=[],wetUv=[],wetCol=[],wetIx=[];
  function join(ix,row,cols){
    if(row===0)return;
    for(let j=0;j<cols-1;j++){
      const i=(row-1)*cols+j;
      ix.push(i,i+1,i+cols,i+1,i+cols+1,i+cols);
    }
  }
  const xs=[];
  for(let x=-extent;x<=extent;x+=3)xs.push(x);
  const bankLeft=[],bankRight=[];
  for(const [row,x] of xs.entries()){
    const {centre:k,half:w}=channel(x);
    const variation=.13*Math.sin(x*.17)+.09*Math.sin(x*.49);
    const edges=[
      [-extent,grade,1,1,1],
      [k-w-7.5,grade,1,1,1],
      [k-w-4.6,grade,.96,.98,.88],
      [k-w-2.8,-.63,1.07,1.05,.88],
      [k-w-.48,-1.32+variation*.16,.95,.87,.65],
      [k-w+.28,-1.68,.75,.73,.52],
      [k-w+1.4,-2.58,.62,.64,.50],
      [k+w-1.4,-2.58,.62,.64,.50],
      [k+w-.28,-1.68,.77,.76,.55],
      [k+w+.48,-1.32+variation*.16,1.0,.95,.74],
      [k+w+2.8,-.63,1.08,1.06,.91],
      [k+w+4.6,grade,.97,1.00,.91],
      [k+w+7.5,grade,1,1,1],
      [extent,grade,1,1,1]
    ];
    for(const [z,y,r,g,b] of edges){
      groundPos.push(x,y,z);groundUv.push(.5+x/(2*extent),.5-z/(2*extent));groundColours.push(r,g,b);
    }
    join(groundIx,row,edges.length);
    const waterEdges=[[-w-.18,1.01,.98,.81],[-w+.80,.87,.89,.80],[-w+1.8,.76,.80,.75],[w-1.8,.77,.80,.74],[w-.80,.89,.90,.81],[w+.18,1.02,.99,.81]];
    for(const [offset,r,g,b] of waterEdges){wetPos.push(x,waterLevel,k+offset);wetUv.push(x/6,(k+offset)/4.8);wetCol.push(r,g,b)}
    join(wetIx,row,waterEdges.length);
    bankLeft.push([x,k-w-6.2]);bankRight.push([x,k+w+2.9]);
  }
  function geometry(p,uv,colours,indices){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(new Float32Array(p),3));
    g.setAttribute('uv',new T.BufferAttribute(new Float32Array(uv),2));
    g.setAttribute('color',new T.BufferAttribute(new Float32Array(colours),3));
    g.setIndex(indices);g.computeVertexNormals();return g;
  }
  ground.geometry.dispose();ground.geometry=geometry(groundPos,groundUv,groundColours,groundIx);
  ground.position.set(0,0,0);ground.rotation.set(0,0,0);ground.material.vertexColors=true;ground.material.needsUpdate=true;
  // The landscaped mesh owns the interior footprint. The horizon starts at its edges.
  // Separate geometry prevents distant, almost coplanar grass layers fighting for depth.
  const outer=18000,inner=extent,points=[],uv=[],col=[],idx=[];
  for(const size of [inner,outer])for(const [sx,sz] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    const x=sx*size,z=sz*size;points.push(x,grade-.015,z);uv.push(.5+x/(2*extent),.5-z/(2*extent));col.push(1,1,1);
  }
  for(let i=0;i<4;i++){const j=(i+1)%4;idx.push(i,j,4+i,j,4+j,4+i)}
  const apronMat=ground.material.clone();
  const apronMesh=object(geometry(points,uv,col,idx),apronMat);apronMesh.name='Distant park ground';apronMesh.userData.buildPhase='base';
  const n=128,normals=new Uint8Array(n*n*4);
  function ripple(u,v){
    const warp=.83*Math.sin(u+v)+.44*Math.sin(2*u-v)+.29*Math.cos(3*v+u);
    return .50*Math.sin(3*u+7*v+warp)+.30*Math.sin(8*u-5*v+1.8*warp)+.20*Math.cos(5*u+12*v-.7*warp);
  }
  for(let z=0;z<n;z++)for(let x=0;x<n;x++){
    const u=x*Math.PI*2/n,v=z*Math.PI*2/n;
    const g=ripple(u+.05,v)-ripple(u-.05,v);
    const h=ripple(u,v+.05)-ripple(u,v-.05);
    normals.set([Math.round(128+38*g),Math.round(128+41*h),253,255],4*(z*n+x));
  }
  const normalMap=new T.DataTexture(normals,n,n);
  normalMap.wrapS=normalMap.wrapT=1000;normalMap.minFilter=1008;normalMap.magFilter=1006;
  normalMap.generateMipmaps=true;normalMap.needsUpdate=true;
  const water=new T.MeshStandardMaterial({color:'#535e4d',metalness:.04,roughness:.42,normalMap,vertexColors:true,envMapIntensity:.34});
  water.normalScale.set(.37,.47);
  const surface=object(geometry(wetPos,wetUv,wetCol,wetIx),water);
  surface.name='Stormwater channel surface';surface.userData.buildPhase='base';
  const gravel=finish('#9b9174'),earth=finish('#8e886f');
  const crossing=roadCoordinate(api.side,channel(-315).centre,'z');
  const cx=crossing.x,cz=channel(cx).centre;
  const path=roadLine(bankLeft.filter((_,i)=>i%4===0));
  ribbon(path,2.25,0,grade+.018,earth,(x)=>Math.abs(x-cx)>6.9);
  for(const sign of [-1,1])ribbon(path,.34,sign*.57,grade+.031,gravel,x=>Math.abs(x-cx)>6.9);
  const headwall=finish('#aaa797'),concrete=finish('#8e9085'),steel=finish('#879292',.46);
  const cover=channel(cx).half+3.45;
  // Twin open concrete boxes under the actual road keep the water continuous.
  box(cx,-.63,cz,13.9,.48,cover*2,headwall);
  box(cx,-2.48,cz,14.9,.24,cover*2,concrete);
  for(const offset of [-cover+.30,0,cover-.30])box(cx,-1.57,cz+offset,14.2,1.83,.46,concrete);
  for(const side of [-1,1]){
    const x=cx+side*6.65;
    box(x,-.39,cz,.52,.51,cover*2+.6,headwall);
    for(const end of [-1,1])box(x+side*1.0,-.97,cz+end*(cover+.46),2.8,1.3,.31,concrete,0,-side*end*.36);
    for(let z=cz-cover-.2;z<=cz+cover+.6;z+=2.65)pole(x,.25,z,.07,1.0,steel);
    for(const h of [.37,.70])box(x,h,cz,.10,.09,cover*2+.65,steel);
  }
  const grass=[finish('#6c7451'),finish('#77805a'),finish('#8b855c')];
  const rush=finish('#746d49');
  const tuft=new T.BufferGeometry();
  const verts=[],ix=[];
  for(let j=0;j<11;j++){
    const angle=rand()*Math.PI*2,dx=Math.cos(angle),dz=Math.sin(angle),height=.5+rand()*.9;
    const radius=rand()*.27,width=.028+rand()*.032,i=verts.length/3;
    verts.push(dx*radius+dz*width,0,dz*radius-dx*width,dx*radius-dz*width,0,dz*radius+dx*width,dx*(radius+.20),height*.71,dz*(radius+.20),dx*(radius+.31),height,dz*(radius+.31));
    ix.push(i,i+1,i+2,i+1,i+3,i+2);
  }
  tuft.setAttribute('position',new T.BufferAttribute(new Float32Array(verts),3));tuft.setIndex(ix);tuft.computeVertexNormals();tuft.userData.sway='reed';
  for(const m of grass)m.side=2;
  const stone=new T.SphereGeometry(1,6,4),stoneColours=[finish('#848879'),finish('#959382'),finish('#858375')];
  let patches=0;
  for(let i=0;i<94;i++){
    const x0=-545+rand()*1080,sign=rand()>.49?1:-1;
    if(Math.abs(x0-cx)<13)continue;
    const len=3+rand()*15,count=8+Math.floor(rand()*21);
    for(let j=0;j<count;j++){
      const x=x0+(rand()-.5)*len, {centre,half}=channel(x),s=.7+rand()*.8;
      const extra=rand()*1.32;
      const z=centre+sign*(half+.25+extra),bottom=-1.39+extra*.23;
      place(tuft,grass[Math.floor(rand()*3)],x,bottom,z,s*.9,s,s*.9,0,rand()*6.28);
      if(j%8===0)pole(x,bottom+.56*s,z,.033,1.12*s,rush,.12,.4,.05);
    }
    patches++;
  }
  for(const sign of [-1,1])for(let i=0;i<70;i++){
    const x=cx+sign*(7+rand()*8),k=channel(x);
    const edge=rand()>.5?1:-1,z=k.centre+edge*(k.half+rand()*1.4),scale=.17+rand()*.30;
    place(stone,stoneColours[i%3],x,-1.47+.26*Math.abs(Math.abs(z-k.centre)-k.half),z,scale*1.32,scale*.58,scale,0,rand()*3);
  }
  return {culvert:[cx,cz],channelLength:2*extent,reedBeds:patches};
}

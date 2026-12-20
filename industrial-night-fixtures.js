import {towers,cabinets,flare,led4500K} from "./industrial-night-layout.js";
import {nightAir} from "./industrial-night-air.js";

function exitTexture(T){
  const c=document.createElement("canvas");c.width=128;c.height=54;const g=c.getContext("2d");
  g.fillStyle="#17643c";g.fillRect(0,0,128,54);g.strokeStyle=g.fillStyle="#d2e5cd";g.lineWidth=3;g.strokeRect(2,2,124,50);
  g.lineWidth=4;g.beginPath();g.moveTo(45,42);g.lineTo(45,10);g.lineTo(61,10);g.lineTo(61,42);g.stroke();
  g.lineCap="round";g.lineJoin="round";g.beginPath();g.arc(28,14,4.1,0,Math.PI*2);g.fill();
  for(const a of [[[15,26],[22,20],[31,22],[36,17]],[[27,22],[23,31],[32,36],[35,44]],[[24,30],[18,39],[11,40]],[[75,26],[109,26],[99,16]],[[109,26],[99,36]]]){g.beginPath();a.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();}
  const texture=new T.Texture(c);texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;return texture;
}

function makeBeacon(T,viewport){
  const clock={value:0},brightness={value:0},size={value:new Float32Array(2)};
  const mat=new T.MeshBasicMaterial({color:0xffffff,transparent:true,depthWrite:false,toneMapped:false});
  mat.customProgramCacheKey=()=>'industrial-obstruction-beacon';
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{redClock:clock,redDim:brightness,redViewport:size});
    s.vertexShader='varying vec2 redUv;varying float redPhase;uniform vec2 redViewport;\n'+s.vertexShader.replace('#include <project_vertex>',`
      vec4 head=modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      vec4 mvPosition=viewMatrix*head;gl_Position=projectionMatrix*mvPosition;
      float actual=.39*projectionMatrix[1][1]*redViewport.y/(2.*max(.1,gl_Position.w));
      gl_Position.xy+=position.xy*(2.*max(10.,actual*4.5)/redViewport)*gl_Position.w;
      redUv=uv-.5;redPhase=fract(dot(head.xz,vec2(.013,.019)));`);
    s.fragmentShader='varying vec2 redUv;varying float redPhase;uniform float redClock,redDim;\n'+s.fragmentShader.replace('#include <map_fragment>',`
      float phase=fract(redClock*.49+redPhase*.85);
      float pulse=smoothstep(.01,.055,phase)*(1.-smoothstep(.44,.55,phase));
      float d=length(redUv);
      diffuseColor=vec4(vec3(.92,.009,.002),redDim*(.43+.57*pulse)*(1.23*exp(-18.*d)+.64*exp(-6.5*d)));
      if(diffuseColor.a<.012)discard;`);
  };
  return {mat,update(now,amount){clock.value=now*.001%4096;brightness.value=amount;size.value[0]=Math.max(1,viewport.width);size.value[1]=Math.max(1,viewport.height);}};
}


export function makeLampGlints(T,lamps,viewport) {
  const screen={value:new Float32Array(2)}, dim={value:0};
  const geom=new T.PlaneGeometry(1,1),mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,toneMapped:false,blending:2,fog:false});
  mat.customProgramCacheKey=()=>"plant-led-diffuser";
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{glassScreen:screen,glassDim:dim});
    shader.vertexShader='uniform vec2 glassScreen;varying vec2 lampPx;varying float gain,diameter;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      vec4 head=modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      vec3 beam=normalize((modelMatrix*instanceMatrix*vec4(0.,1.,0.,0.)).xyz);
      vec4 mvPosition=viewMatrix*head;
      float distanceToGlass=length(mvPosition.xyz);
      vec3 eye=normalize(cameraPosition-head.xyz);
      gain=(.72+.28*smoothstep(-.64,.72,dot(eye,beam)))*(.86+.14*sin(head.x*.77+head.y));
      gain*=1.-.86*smoothstep(1050.,5300.,distanceToGlass);
      float pixels=length(instanceMatrix[0].xyz)*projectionMatrix[1][1]*glassScreen.y/(2.*max(1.,distanceToGlass));
      float sensor=clamp(glassScreen.y/970.,.76,1.65);
      diameter=clamp(2.52*sensor+pixels*.95,1.8,7.6*sensor);
      float extent=diameter*4.7;
      mvPosition.z+=min(.98,.37+distanceToGlass*.0026);
      gl_Position=projectionMatrix*mvPosition;
      lampPx=position.xy*2.*extent;
      gl_Position.xy+=lampPx*(2./glassScreen)*gl_Position.w;`);
    shader.fragmentShader='uniform float glassDim;varying vec2 lampPx;varying float gain,diameter;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      float d=length(lampPx)/diameter;
      float core=exp(-4.2*d*d);
      float air=exp(-1.21*d);
      vec2 ray=abs(mat2(.993,.117,-.117,.993)*lampPx);
      float crossRay=exp(-2.4*min(ray.x,ray.y))*exp(-.91*d);
      float alpha=glassDim*gain*(1.36*core+.49*air+.255*crossRay);
      if(alpha<.004)discard;
      diffuseColor=vec4(mix(vec3(1.,.79,.51),vec3(1.),core),min(1.,alpha));`);
  };
  const m=new T.InstancedMesh(geom,mat,lamps.length),p=new T.Object3D(),up=new T.Vector3(0,1,0),d=new T.Vector3();
  lamps.forEach((l,i)=>{d.fromArray(l.axis);p.position.fromArray(l.at).addScaledVector(d,l.kind==="street"?0:.13);
    p.quaternion.setFromUnitVectors(up,d);const width=l.kind==="mast"||l.kind==="area"?.54:l.kind==="cabinet"?.13:.41;
    p.scale.set(width,1,1);p.updateMatrix();m.setMatrixAt(i,p.matrix);
  });
  m.name="防爆灯具可见灯芯";m.raycast=()=>{};m.renderOrder=5;
  return {mesh:m,update(n){screen.value[0]=Math.max(1,viewport.width);screen.value[1]=Math.max(1,viewport.height);dim.value=n;},
    dispose(){geom.dispose();mat.dispose();}};
}

export function createNightFixtures(T,scene,fixtures,viewport){
  const root=new T.Group();root.name="厂区夜间照明";scene.add(root);
  const glints=makeLampGlints(T,fixtures.filter(l=>l.kind!=="flare"),viewport);
  const sources=new T.Group(),hardware=new T.Group(),beacons=new T.Group(),mist=new T.Group();
  root.add(hardware,sources);sources.add(beacons,mist,glints.mesh);
  const box=new T.BoxGeometry(1,1,1),round=new T.CylinderGeometry(1,1,1,12),orb=new T.SphereGeometry(1,10,6),quad=new T.PlaneGeometry(1,1);
  const steel=new T.MeshStandardMaterial({color:0x66706e,metalness:.66,roughness:.63});
  const iron=new T.MeshStandardMaterial({color:0x343a3b,metalness:.54,roughness:.72});
  const pipe=new T.MeshStandardMaterial({color:0x8b8980,metalness:.65,roughness:.48});
  const lens=new T.MeshBasicMaterial({color:0xffffff});
  const warningLight=makeBeacon(T,viewport),beacon=warningLight.mat;
  const indicators=[0xe33322,0x61ad64,0xd6a13c].map(color=>new T.MeshBasicMaterial({color}));
  const signTexture=exitTexture(T);
  const sign=new T.MeshBasicMaterial({map:signTexture,color:0xb0c8b1});
  const scratch=new T.Object3D(),up=new T.Vector3(0,1,0),dir=new T.Vector3(),batches=new Map();
  function part(name,group,geo,mat,p,size,axis){
    scratch.position.fromArray(p);scratch.quaternion.identity();
    if(axis)scratch.quaternion.setFromUnitVectors(up,dir.fromArray(axis).normalize());
    scratch.scale.fromArray(size);scratch.updateMatrix();
    let batch=batches.get(name);
    if(!batch){batch={group,geo,mat,matrices:[]};batches.set(name,batch);}
    batch.matrices.push(scratch.matrix.clone());
  }
  function bar(name,a,b,r,mat=steel){
    const axis=b.map((x,i)=>x-a[i]);const len=Math.hypot(...axis);
    part(name,hardware,round,mat,a.map((x,i)=>(x+b[i])/2),[r,len,r],axis);
  }
  for(const light of fixtures){
    const {at,axis,kind,base}=light;
    if(kind==="flare")continue;
    const w=(kind==="platform"||kind==="gallery"||kind==="crown")?.38:kind==="mast"?.80:kind==="cabinet"?.23:.55;
    const radius=kind==="mast"?.15:kind==="platform"?.042:.072;
    const behind=at.map((x,i)=>x-axis[i]*.25);
    if(kind==="street"){
      part("既有路灯的扩散玻璃",sources,box,lens,at,[.65,.053,.26],[0,-1,0]);
      continue;
    }
    if(kind==="cabinet"){
      const anchor=[light.aim[0]-.27,light.aim[1]+.61,light.aim[2]-.19], elbow=[anchor[0],behind[1],anchor[2]];
      bar("柜灯支架",anchor,elbow,.025);bar("柜灯支架",elbow,behind,.025);
    } else bar("照明支柱",[behind[0],base,behind[2]],behind,radius);
    if(kind==="mast"||kind==="grade"||kind==="yard")part("灯柱基础",hardware,box,iron,[behind[0],base+.12,behind[2]],[radius*4,.24,radius*4]);
    part("隔爆灯铸铝壳",hardware,box,iron,at,[w,.20,w*.78],axis);
    const face=at.map((x,i)=>x+axis[i]*.108);
    part("防爆 LED 灯面 · 4500 K",sources,box,lens,face,[w*.81,.025,w*.61],axis);
    // Protective ribs sit just ahead of the toughened glass.
    const side=dir.set(0,0,1).applyQuaternion(scratch.quaternion).toArray();
    for(const sign of [-1,1])part("灯面护栅",hardware,box,steel,face.map((v,i)=>v+axis[i]*.023+side[i]*w*.165*sign),[w*.86,.024,.018],axis);
  }
  for(const [,cx,cz,radius,top] of towers){
    const x=cx+radius*.48,z=cz+radius*.34;
    bar("障碍灯安装座",[x,top-1.45,z],[x,top+1.43,z],.10,iron);
    part("航空障碍灯 · 小型红光罩",beacons,quad,beacon,[x,top+1.59,z],[.28,.28,1]);
  }
  for(const [x,y,z] of cabinets){
    for(let i=0;i<3;i++){
      const dx=(i-1)*.155;
      part("控制柜指示灯压圈",hardware,round,iron,[x+dx,y,z+.007],[.049,.018,.049],[0,0,1]);
      part("控制柜"+["红","绿","黄"][i]+"色灯帽",sources,orb,indicators[i],[x+dx,y,z+.027],[.035,.035,.016]);
    }
  }
  for(const [x,y,z] of [[39.88,2.7,138.36],[22.0,2.4,138.36],[-129,1.75,79.7],[-75.4,1.7,79.7],[26.5,1.35,77.25],[103.2,1.35,77.25],[.8,2.05,169.3],[-187,2.2,138.2]]){
    if(z!==138.36)bar("疏散标志立柱",[x,.15,z-.06],[x,y+.12,z-.06],.035,iron);
    part("疏散标志背板",hardware,box,iron,[x,y,z],[.66,.30,.045]);
    part("低亮度疏散方向标志",sources,quad,sign,[x,y,z+.026],[.62,.26,1]);
  }

  // The floodlight feeders follow the platforms. Their trays, hangers and riser clamps
  // are anchored to the surveyed deck edges and column bays.
  const enamel=new T.MeshStandardMaterial({color:0x394d57,metalness:.51,roughness:.44});
  const railMetal=new T.MeshStandardMaterial({color:0x819195,metalness:.72,roughness:.37});
  const beam=(name,a,b,w,d,mat)=>{const axis=b.map((v,i)=>v-a[i]);part(name,hardware,box,mat,a.map((v,i)=>(v+b[i])*.5),[w,Math.hypot(...axis),d],axis);};
  for(const [index,[,x,z,r,top,tiers]] of towers.entries()) {
    const bearing=.4+index*.77,ux=Math.cos(bearing),uz=Math.sin(bearing),shell=r-.83;
    for(let line=0;line<2;line++){
      const rx=x+(shell+.13)*ux+uz*line*.19,rz=z+(shell+.13)*uz-ux*line*.19;
      bar("塔身照明铠装线管",[rx,2.0,rz],[rx,top-1.2,rz],line?.048:.075,railMetal);
      for(let y=4.7;y<top-1.55;y+=3.8)part("线管抱箍",hardware,round,iron,[rx,y,rz],[line?.059:.088,.105,line?.059:.088]);
      if(line===0)for(let n=0;n<tiers;n++){
        const y=8+n*7.5;
        part("平台防爆接线盒",hardware,box,steel,[rx+ux*.09,y+1.08,rz+uz*.09],[.32,.42,.23]);
      }
    }
    for(let n=0;n<tiers;n++)for(let k=0;k<8;k++){
      const a=k*Math.PI/4+.09,c=Math.cos(a),d=Math.sin(a),y=8+n*7.5;
      beam("环台斜托架",[x+(shell+.02)*c,y-.88,z+(shell+.02)*d],[x+(r-.05)*c,y-.14,z+(r-.05)*d],.10,.09,enamel);
    }
  }
  const bays=[
    [[-131,-112,-94,-75],[-143,-111,-79],[7.1,14.1,22.1,28.1]],
    [[-66,-49,-33,-16],[-143,-111,-79],[6.6,13.1,20.1,25.1]],
    [[-132,-113,-95,-76],[-45,-18.5,8],[5.6,11.6,18.1]],
    [[15,40,66,91],[-3,3],[6.6,13.1]]
  ];
  for(const [posts,rows,decks] of bays){
    for(const [row,edge] of rows.entries()) for(const [tier,y] of decks.entries()){
      const z=edge+(row===0?.45:-.45);
      for(const dz of [-.21,.21])beam("格栅下电缆桥架侧板",[posts[0],y-.44,z+dz],[posts.at(-1),y-.44,z+dz],.061,.19,railMetal);
      for(let x=posts[0];x<posts.at(-1);x+=1.65)beam("桥架横档",[x,y-.50,z-.21],[x,y-.50,z+.21],.07,.045,enamel);
      for(const [i,x] of posts.entries()){
        bar("桥架吊杆",[x,y-.56,z+.25],[x,y+.06,z+.25],.032);
        if(i===posts.length-1)continue;
        const right=posts[i+1],bottom=tier?decks[tier-1]:.56;
        if((i+tier+row)%3===0){
          const centre=(x+right)/2;
          beam("钢架人字支撑",[x+.23,bottom+.25,z],[centre,y-.30,z],.16,.17,enamel);
          beam("钢架人字支撑",[right-.23,bottom+.25,z],[centre,y-.30,z],.16,.17,enamel);
          part("钢架节点连接板",hardware,box,railMetal,[centre,y-.35,z],[.54,.49,.095]);
        }
      }
    }
  }
  const [fx,,fz]=flare,tip=39;
  part("火炬基础",hardware,box,steel,[fx,.21,fz],[4.2,.42,4.2]);
  bar("放空立管",[fx,.3,fz],[fx,tip,fz],.33,pipe);
  for(let level=0;level<5;level++)for(let leg=0;leg<3;leg++){
    const vertex=(i,k)=>{const angle=i*Math.PI*2/3+.34;const r=2.22-k*.31;return [fx+r*Math.cos(angle),.32+k*6.25,fz+r*Math.sin(angle)];};
    bar("火炬架斜柱",vertex(leg,level),vertex(leg,level+1),.078);
    bar("火炬架横撑",vertex(leg,level),vertex((leg+1)%3,level),.054);
    bar("火炬架斜撑",vertex(leg,level),vertex((leg+1)%3,level+1),.041);
  }
  bar("耐热火炬头",[fx,tip-2.1,fz],[fx,tip+.12,fz],.46,iron);
  part("火炬检修平台",hardware,round,steel,[fx,31.7,fz],[1.62,.12,1.62]);
  for(const [name,b] of batches){
    const m=new T.InstancedMesh(b.geo,b.mat,b.matrices.length);
    b.matrices.forEach((v,i)=>m.setMatrixAt(i,v));m.name=name;m.raycast=()=>{};b.group.add(m);
  }
  const media=nightAir(T,mist,fixtures,fx,tip,fz);
  // All fixture transforms are static. Prepare their bounds before the first visible draw.
  root.traverse(item=>{if(item.isInstancedMesh && item.frustumCulled)item.computeBoundingSphere();});
  const resources=[box,round,orb,quad,steel,iron,pipe,enamel,railMetal,lens,beacon,sign,signTexture,...indicators];
  return {root,
    sync(now,amount,weather,ready,outdoor,vents){
      root.visible=ready&&outdoor;sources.visible=amount>.012;
      lens.color.setRGB(...led4500K).multiplyScalar(7.2*amount);
      glints.update(amount);
      warningLight.update(now,amount);
      sign.color.setRGB(.70*amount,.90*amount,.69*amount);
      media.update(now*.001,amount,weather,vents);
    },
    dispose(){root.removeFromParent();root.traverse(n=>{if(n.isInstancedMesh)n.dispose();});for(const o of resources)o.dispose();glints.dispose();media.dispose();}
  };
}

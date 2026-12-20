export function nightAir(T,group,fixtures,x,top,z){
  const skyline=distantHorizon(T,group);
  const time={value:0},night={value:0},humidity={value:0},wind={value:0};
  const geometry=new T.PlaneGeometry(1,1),pieces=[];
  const noise=`float nh(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*4375.54);}
    float haze(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(nh(i),nh(i+vec2(1,0)),f.x),mix(nh(i+vec2(0,1)),nh(i+1.),f.x),f.y);}`;
  function billboards(name,items,fragment){
    const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false});
    if(name.includes("火舌"))mat.toneMapped=false;
    mat.customProgramCacheKey=()=>name;
    mat.onBeforeCompile=s=>{
      Object.assign(s.uniforms,{nt:time,nightDim:night,humidity,nightWind:wind});
      s.vertexShader='varying vec2 sheetUV;varying float sheetSeed;\n'+s.vertexShader.replace('#include <project_vertex>',`
        vec4 center=modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        vec4 mvPosition=viewMatrix*center;
        mvPosition.xy+=position.xy*vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
        sheetUV=uv;sheetSeed=dot(center.xyz,vec3(.83,.61,.12));
        gl_Position=projectionMatrix*mvPosition;`);
      s.fragmentShader='varying vec2 sheetUV;varying float sheetSeed;uniform float nt,nightDim,humidity,nightWind;\n'+noise+'\n'+s.fragmentShader.replace('#include <map_fragment>',fragment);
    };
    const mesh=new T.InstancedMesh(geometry,mat,items.length),o=new T.Object3D();
    for(const [i,[px,py,pz,w,h]] of items.entries()){o.position.set(px,py,pz);o.scale.set(w,h,1);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);}
    mesh.name=name;mesh.raycast=()=>{};mesh.frustumCulled=false;mesh.renderOrder=3;group.add(mesh);pieces.push(mat);
    return mesh;
  }
  billboards("火炬·橙黄火舌",[[x,top+2.65,z,3.3,5.5]],`
    float h=sheetUV.y, flow=nt*2.9;
    float tongues=haze(vec2(h*5.,flow))-.5;
    float dx=(sheetUV.x-.50)-(tongues*.30+nightWind*.10)*h*h;
    float radius=(.24+.085*sin(h*5.1))*(1.-pow(h,.74));
    float ragged=.69+.46*haze(vec2(sheetUV.x*8.,h*7.-flow*2.));
    float envelope=(1.-smoothstep(max(.003,radius*ragged-.052),radius*ragged+.012,abs(dx)));
    float tip=1.-smoothstep(.69,1.,h+.13*(.5-haze(vec2(flow*.8,1.4))));
    float base=smoothstep(0.,.11,h);
    float core=(1.-smoothstep(.025,.135,abs(dx)))*(1.-smoothstep(.05,.66,h));
    diffuseColor=vec4(mix(vec3(1.,.175,.009),vec3(1.,.67,.072),core),envelope*tip*base*nightDim);
    if(diffuseColor.a<.012)discard;`);
  const steam=[];
  // The cooling fans exhaust at the two real outlet rows. Each plume expands and drifts downwind.
  for(const [sx,sy,sz,scale] of [[x,top+4.2,z,.85],[-215,13.45,-97,1.28],[-215,13.45,-85,1.05],[-183,13.45,-97,1.02],[-183,13.45,-85,.83],[58,7,55,.31]]){
    for(let i=0;i<7;i++){
      const t=i/6;
      steam.push([sx+(i*.67+i*i*.17)*scale,sy+(1.1+12.7*t)*scale,sz-i*.37*scale,
        (3.0+9.0*t)*scale,(3.2+6.8*t)*scale]);
    }
  }
  // Steam begins just inside the three open rims built in services.py.
  for(const [sx,sy,sz,r] of [[-1824,124,-150,38],[-1633,133,-150,40],[-1727,106,-20,33]]){
    for(let i=0;i<10;i++){
      const t=i/9;
      steam.push([sx+t*24+51*t*t,sy+r*(.21+2.52*t),sz-19*t,r*(1.69+2.9*t),r*(1.4+1.65*t)]);
    }
  }
  const vapour=`
    vec2 p=(sheetUV-.5)*2.;
    p.x+=nightWind*.28*(p.y+.7);
    vec2 drift=vec2(sheetSeed*.47-nt*(.11+nightWind*.045),sheetSeed*.16-nt*.18);
    float coarse=haze(sheetUV*3.6+drift);
    float detail=haze(sheetUV*9.+drift*1.7+coarse*1.3);
    float cloud=.70*coarse+.30*detail;
    float edge=length(p+vec2((cloud-.5)*.47,(detail-.5)*.18));
    float puff=(1.-smoothstep(.30,1.03,edge))*smoothstep(.20,.78,cloud);
    float a=puff*(.16+humidity*.12)*nightDim;
    diffuseColor=vec4(mix(vec3(.26,.35,.39),vec3(.75,.82,.83),cloud),a);if(a<.003)discard;`;
  billboards("火炬白烟与冷却区蒸汽",steam,vapour);
  let plumes;
  function steamOutlets(vents){
    const jets=[];
    for(const [x,y,z,r] of vents){
      for(let i=0;i<9;i++){
        const u=i/8;
        const width=r*((y<33?1.7:.29)+2.95*u);
        jets.push([x+r*u*(.82+1.52*u),y+r*(.10+3.42*u),z-.58*r*u,width,width*.89]);
      }
    }
    return billboards("装置区 · 高位排汽与风机水汽",jets,vapour);
  }
  const cone=new T.CylinderGeometry(.055,1,1,16,1,true);
  const ray=new T.MeshBasicMaterial({color:0xffffff,transparent:true,depthWrite:false});
  ray.customProgramCacheKey=()=>'industrial-fog-rays';
  ray.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{nightDim:night,humidity});
    s.vertexShader='varying vec2 rayUv;\n'+s.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nrayUv=uv;');
    s.fragmentShader='varying vec2 rayUv;uniform float nightDim,humidity;\n'+s.fragmentShader.replace('#include <map_fragment>',`float fade=smoothstep(.0,.43,rayUv.y)*(1.-smoothstep(.86,1.,rayUv.y));
      diffuseColor=vec4(vec3(.69,.71,.70),fade*(.013+.037*humidity)*nightDim);`);
  };
  const list=fixtures.filter((l,i)=>(l.kind==='rack'&&i%13===0)||(l.kind==='platform'&&i%17===0)||l.kind==='mast'&&i%3===0);
  const beams=new T.InstancedMesh(cone,ray,list.length),o=new T.Object3D(),up=new T.Vector3(0,-1,0);
  list.forEach((l,i)=>{const len=l.kind==='mast'?13:l.kind==='rack'?5.4:2.7;
    o.quaternion.setFromUnitVectors(up,new T.Vector3(...l.axis));o.position.fromArray(l.at).addScaledVector(new T.Vector3(...l.axis),len*.5);
    o.scale.set(len*.29,len,len*.29);o.updateMatrix();beams.setMatrixAt(i,o.matrix);});
  beams.name="潮湿空气中的局部光束";beams.raycast=()=>{};group.add(beams);
  return {update(t,amount,w,vents){
      if(vents&&!plumes)plumes=steamOutlets(vents);
      if(plumes)plumes.visible=!!vents;
      skyline.update(amount,w);time.value=t%4096;night.value=amount;humidity.value=Math.max(w.fog,w.rain*.78,w.snow*.5);wind.value=w.windX*w.wind;
    },
    dispose(){skyline.dispose();for(const mat of pieces)mat.dispose();geometry.dispose();ray.dispose();cone.dispose();}};
}

// Distant atmospheric scenery sits beyond the modeled district and never participates in picking.
function distantHorizon(T,group) {
  const shape=new T.CylinderGeometry(7300,7300,735,144,1,true);
  const paint=new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide??2,toneMapped:false,fog:false});
  paint.customProgramCacheKey=()=>"industrial-distant-hills";
  paint.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`vec4 mvPosition=modelMatrix*vec4(transformed,1.);
      mvPosition.xz+=cameraPosition.xz;mvPosition=viewMatrix*mvPosition;
      gl_Position=projectionMatrix*mvPosition;`);
  };
  const horizon=new T.Mesh(shape,paint);horizon.frustumCulled=false;
  horizon.name="远景山脊与园区灯火";horizon.position.y=221;horizon.raycast=()=>{};horizon.renderOrder=-3;horizon.visible=false;group.add(horizon);
  let image,texture,disposed=false,retryAt=0;
  function read() {
    image=new Image();
    image.onload=()=>{if(disposed)return;texture=new T.Texture(image);texture.colorSpace=T.SRGBColorSpace;
      texture.minFilter=T.LinearMipmapLinearFilter??1008;texture.generateMipmaps=true;texture.needsUpdate=true;paint.map=texture;paint.needsUpdate=true;};
    image.onerror=()=>{image=null;retryAt=Date.now()+60000;};
    image.src=new URL("./assets/industrial-distant-horizon.png",import.meta.url).href;
  }
  // Include the sky strip in the opening material warm-up even in daylight.
  read();
  return {update(amount,w){if(amount>.012&&!image&&Date.now()>retryAt)read();horizon.visible=!!texture&&amount>.012;
    paint.opacity=amount*Math.exp(-2.4*w.fog-.72*w.rain-1.2*w.snow);},
    dispose(){disposed=true;if(image){image.onload=null;image.onerror=null;}texture?.dispose();shape.dispose();paint.dispose();}};
}

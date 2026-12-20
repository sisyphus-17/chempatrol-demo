import {grid,signature,led4500K} from "./industrial-night-layout.js";

import {sectionMaterialSource} from "./equipment-internals.js";

const fieldDefinitions = `uniform float plantNight, plantShadowTile;
uniform sampler2D plantLights, plantCells, plantShadows;
const vec3 plantGridOrigin = vec3(-252.,-4.,-180.);
const ivec3 plantGridSize = ivec3(84,16,60);

uniform sampler2D plantRadiometry;
uniform float plantRadiometryReady;
vec4 plantBounceSlice(float row, vec2 horizontal) {
  vec2 tile=vec2(mod(row,6.)*84.,floor(row/6.)*60.);
  return texture2D(plantRadiometry,(tile+horizontal+.5)/512.);
}
vec4 plantBounceAt(vec3 p){
  vec3 g=clamp((p-plantGridOrigin)/6.-.5,vec3(0.),vec3(83.,15.,59.));
  float y=floor(g.y);
  return mix(plantBounceSlice(y,g.xz),plantBounceSlice(min(15.,y+1.),g.xz),fract(g.y));
}
vec3 plantReflectionBand(float zone,float lod,vec2 uv) {
  vec2 p=vec2(zone*128.+1.+126.*uv.x,184.+64.*lod+1.5+61.*uv.y);
  vec3 sampleColor=texture2D(plantRadiometry,p/512.).rgb;
  return sampleColor*sampleColor*12.;
}
vec3 plantReflection(float zone,vec3 direction,float roughness) {
  vec2 uv=vec2(atan(direction.z,direction.x)*.15915494+.5,asin(clamp(direction.y,-1.,1.))*.31830989+.5);
  float level=clamp((roughness-.05)/.22,0.,4.),low=floor(level);
  return mix(plantReflectionBand(zone,low,uv),plantReflectionBand(zone,min(4.,low+1.),uv),fract(level));
}
float plantDepth(ivec2 p) {
  vec4 bytes = texelFetch(plantShadows, ivec2(p.x/2,p.y), 0);
  vec2 d = (p.x & 1) == 0 ? bytes.rg : bytes.ba;
  return dot(d, vec2(65280.,255.)) / 65534.;
}
float plantVisibility(int idx, vec3 d, vec3 axis, float distZ, float extent, float range, float incidence, vec3 receiverN) {
  vec3 right = normalize(cross(axis,abs(axis.y)>.985 ? vec3(0,0,1) : vec3(0,1,0)));
  vec3 up = cross(right,axis);
  vec2 uv = vec2(dot(d,right),dot(d,up))/(distZ*extent)*.5+.5;
  ivec2 size = textureSize(plantShadows,0);
  int tile = int(plantShadowTile), cols = size.x*2/tile;
  ivec2 base = ivec2(idx%cols,idx/cols)*tile;
  vec2 texel = clamp(uv*float(tile)-.5,vec2(0),vec2(float(tile)-1.001));
  ivec2 a = base+ivec2(floor(texel));
  float footprint=2.*distZ*extent/float(tile);
  vec3 worldN=dot(receiverN,d)>0. ? -receiverN : receiverN;
  float plane=dot(worldN,d), denominator=plane/distZ;
  vec2 slope=vec2(dot(worldN,right),dot(worldN,up))*2.*extent/float(tile);
  vec2 f=fract(texel);
  float bias=.05+.42*footprint+.035*(1.-incidence);
  float limit=min(2.2,footprint*5.);
  vec4 stepUV=vec4(-f.x,1.-f.x,-f.y,1.-f.y);
  vec4 den=denominator+slope.x*stepUV.xyxy+slope.y*stepUV.zzww;
  vec4 expect=clamp(plane/min(den,vec4(-.0001)),distZ-limit,distZ+limit);
  vec4 test=(expect-bias)/range;
  vec4 depth=vec4(plantDepth(a),plantDepth(a+ivec2(1,0)),plantDepth(a+ivec2(0,1)),plantDepth(a+ivec2(1,1)));
  vec4 lit=step(test,depth);
  return mix(mix(lit.x,lit.y,f.x),mix(lit.z,lit.w,f.x),f.y);
}`;
const fieldLighting = `#ifdef RE_Direct
if (plantNight > .001 && plantShadowTile > 0.) {
  vec3 siteWorld = ((vec4(geometryPosition,1.) - viewMatrix[3])*viewMatrix).xyz;
  vec3 faceNormal=cross(dFdx(siteWorld),dFdy(siteWorld));
  faceNormal*=inversesqrt(max(1.e-16,dot(faceNormal,faceNormal)));
  ivec3 cell = ivec3(floor((siteWorld-plantGridOrigin)/6.));
  if (all(greaterThanEqual(cell,ivec3(0))) && all(lessThan(cell,plantGridSize))) {
    ivec2 row = ivec2(cell.x*2,cell.y*plantGridSize.z+cell.z);
    vec3 bounced=vec3(0.);
    if (plantRadiometryReady>.5) {
      vec4 probe=plantBounceAt(siteWorld);
      vec3 N=normalize((vec4(geometryNormal,0.)*viewMatrix).xyz);
      float energy=probe.r*probe.r*12.;
      float wrap=clamp(.86+dot((probe.gba*2.-1.),N)*.64,.36,1.48);
      // Light reflected off decking, paving and vessels arrives from several directions.
      irradiance+=0.075*plantNight*energy*wrap*vec3(.91,.94,1.0);
    }
    vec4 ids=texelFetch(plantCells,row,0);
    for (int k=0;k<8;k++) {
      if(k==4)ids=texelFetch(plantCells,row+ivec2(1,0),0);
      int id=int(ids[k%4]) - 1;
      if(id<0)break;
      vec4 location=texelFetch(plantLights,ivec2(0,id),0);
      vec3 ray=siteWorld-location.xyz;
      float d2=dot(ray,ray), range=location.w;
      if(d2>range*range || d2<.002)continue;
      vec4 lamp=texelFetch(plantLights,ivec2(1,id),0);
      float axial=dot(ray,lamp.xyz), cosine=axial*inversesqrt(d2);
      vec4 optics=texelFetch(plantLights,ivec2(2,id),0);
      vec3 tint=mix(vec3(${led4500K.map(c=>c.toFixed(4)).join(",")}),vec3(1.15,.80,.40),min(1.,optics.w));
      if(optics.w>1.)tint=vec3(1.,.34,.065);
      float fall=clamp(1.-d2/(range*range),0.,1.);
      float spill=smoothstep(lamp.w-.42,lamp.w+.07,cosine);
      bounced+=tint*(.16*optics.z*fall*fall*spill/(5.+d2));
      if(cosine<=lamp.w)continue;
      vec3 L=normalize(mat3(viewMatrix)*(-ray));
      float incidence=dot(geometryNormal,L);
      if(incidence<=0.)continue;
      float beam=smoothstep(lamp.w,optics.y,cosine);
      float cutoff=clamp(1.-d2*d2/(range*range*range*range),0.,1.);
      float visible=plantVisibility(id,ray,lamp.xyz,axial,optics.x,range,incidence,faceNormal);
      IncidentLight workLamp;
      workLamp.direction=L;
      workLamp.color=tint*(plantNight*optics.z*1.65*beam*cutoff*cutoff*visible/max(.65,d2));
      workLamp.visible=true;
      RE_Direct(workLamp,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
    }
    irradiance+=plantNight*min(bounced,vec3(1.5));
  }
}
#endif`;
const nightReflection = district => `if (plantNight>.001 && plantRadiometryReady>.5) {
  vec3 p=((vec4(geometryPosition,1.)-viewMatrix[3])*viewMatrix).xyz;
  vec3 N=normalize((vec4(geometryNormal,0.)*viewMatrix).xyz);
  vec3 V=normalize((vec4(geometryViewDir,0.)*viewMatrix).xyz);
  vec3 reflection=normalize(mix(reflect(-V,N),N,material.roughness*material.roughness));
  ${district?`
  vec2 energy=xgIrradiance(p).rg;
  float edgeMask=1.;
  float level=min(1.33,dot(energy,energy)*1.43);
  float zone=p.x>905.&&p.z<0.?2.:p.z>120.?3.:p.x<0.?0.:1.;`:`
  vec4 local=plantBounceAt(p);
  float edgeMask=1.-smoothstep(0.,22.,max(abs(p.x)-242.,abs(p.z)-169.));
  float level=min(1.4,local.r*local.r*4.7)*edgeMask;
  float zone=p.x>116.?2.:p.z>12.?3.:p.x < -4.?0.:1.;`}
  vec3 siteRadiance=plantReflection(zone,reflection,material.roughness);
  radiance=mix(radiance,siteRadiance*vec3(.96,.92,.82)*(.15+level)*.49,plantNight*edgeMask);
  iblIrradiance+=0.075*plantNight*level*vec3(.40,.50,.54);
}`;
const windowLighting = `if (plantNight > .001) {
  vec3 p=((vec4(geometryPosition,1.)-viewMatrix[3])*viewMatrix).xyz;
  bool side=abs(abs(p.x-38.)-17.15)<.38;
  bool front=abs(abs(p.z-124.)-14.15)<.38;
  if((side || front) && abs(p.x-38.)<17.55 && abs(p.z-124.)<14.55 && p.y>1. && p.y<31.5){
    float floorId=floor((p.y-.60)/3.9);
    float across=side?p.z-109.85:p.x-20.85;
    float u=across/(side?3.48:3.76), v=(p.y-1.05-floorId*3.9)/2.8;
    float seed=fract(sin(dot(vec2(floor(u)+float(side)*12.,floorId),vec2(23.72,54.83)))*1747.31);
    float occupied=floorId==2.?mix(.52,.86,seed):mix(.015,.47,smoothstep(.47,.76,seed));
    float trim=smoothstep(.009,.038,min(fract(u),1.-fract(u)))*smoothstep(-.02,.05,v)*(1.-smoothstep(.94,1.02,v));
    vec3 sight=normalize(p-cameraPosition);
    float depth=1.65/max(.28,abs(side?sight.x:sight.z));
    float backU=fract(u+(side?sight.z:sight.x)*depth/3.6);
    float backV=v+sight.y*depth/2.8;
    float partitions=.68+.32*smoothstep(.025,.095,min(backU,1.-backU));
    float desk=.12+.055*floor(seed*3.);
    float screen=smoothstep(.22,.27,backU)*(1.-smoothstep(.59,.64,backU))*(seed>.36?1.:0.);
    float furnishing=mix(.46,.96,smoothstep(desk+screen*.12-.018,desk+screen*.12+.018,backV));
    float slats=seed>.66 ? .86+.14*smoothstep(.1,.8,fract((v+.06*backU)*14.)) : 1.;
    float ceiling=.58+.42*smoothstep(.25,.88,v);
    totalEmissiveRadiance+=plantNight*occupied*trim*ceiling*partitions*furnishing*slats*vec3(.91,.57,.29);
  }
}`;

// Separate WebGL contexts own their GPU textures, but the dashboard and its same-origin
// viewer can reuse the same immutable shadow data throughout a tab's lifetime.
async function readPackedLighting(asset) {
  const response=await fetch(new URL(asset,import.meta.url),{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error(asset+" "+response.status);
  const bytes=await response.arrayBuffer();
  if(new Uint8Array(bytes)[0]!==31)return bytes;
  const unpacked=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(unpacked).arrayBuffer();
}

function readField(fixtures) {
  let host=window;
  try { if(window.top.location.origin===location.origin)host=window.top; } catch {}
  const key=Symbol.for("ChemPatrol.industrialNight."+signature(fixtures));
  if(host[key])return host[key];
  const request=(async()=>{
    const [bytes,optics]=await Promise.all([
      readPackedLighting("./assets/industrial-night-shadows.bin"),
      readPackedLighting("./assets/industrial-night-radiance.bin")
    ]);
    const [magic,hash,count,tile,cols,rows,n,depth]=new Uint32Array(bytes,0,8);
    if(magic!==0x49504e31||hash!==signature(fixtures)||count!==fixtures.length||n!==grid.size.reduce((a,b)=>a*b,grid.slots)||depth!==tile*tile*cols*rows*2||bytes.byteLength!==32+n*2+depth)throw Error("Industrial lighting layout mismatch");
    const opticalHeader=new Uint32Array(optics,0,4);
    if(opticalHeader[0]!==0x4e524432 || opticalHeader[1]!==signature(fixtures) || opticalHeader[2]!==512 || optics.byteLength!==16+512*512*4)throw Error("Night radiance layout mismatch");
    return {radiometry:new Uint8Array(optics,16),tile,cols,rows,cells:Float32Array.from(new Uint16Array(bytes,32,n)),depth:new Uint8Array(bytes,32+n*2,depth)};
  })();
  host[key]=request;
  request.catch(()=>{if(host[key]===request)delete host[key];});
  return request;
}

// Model imports can finish before or after the district. Both light fields
// follow those objects when they move, without modifying saved map data.
export function watchPlacedModels(scene, install) {
  const added = ({child}) => { if (child.userData.aiInstance) install(child); };
  for (const child of scene.children) added({child});
  scene.addEventListener("childadded", added);
  return () => scene.removeEventListener("childadded", added);
}

export function createWorkLighting(three, fixtures, renderer){
  const lightChunk = three.lightsFragmentBegin ?? three.ShaderChunk?.lights_fragment_begin;
  const directLighting = lightChunk?.replace(
    "directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap",
    "directLight.visible && receiveShadow && directionalLightShadow.shadowIntensity > 0.0 ) ? getShadow( directionalShadowMap"
  ) ?? "#include <lights_fragment_begin>";
  const uniforms={plantNight:{value:0},plantShadowTile:{value:0},plantRadiometryReady:{value:0}};
  const owned=[], hooks=new Map(),known=new WeakSet(),abort=new AbortController();
  function texture(data,w,h,type) {
    const tex=new three.DataTexture(data,w,h,three.RGBAFormat,type);
    tex.generateMipmaps=false;tex.flipY=false;tex.needsUpdate=true;owned.push(tex);return tex;
  }
  // Calibrate the photograph-like exposure per fixture group after loading the existing shadow map.
  const opticsByKind={
    area:[.27,.18],street:[.29,.91],yard:[.56,.6],rack:[.82,.40],gallery:[.97,.24],
    tower:[1.19,.51],platform:[1.45,.72],crown:[.88,.60],flare:[1,2]
  };
  const lightData=new Float32Array(fixtures.length*12);
  for(const [i,lamp] of fixtures.entries()){
    const a=lamp.angle*Math.PI/180, k=i*12;
    const [power,warm]=opticsByKind[lamp.kind]??[.73,.25];
    lightData.set([...lamp.at,lamp.reach,...lamp.axis,Math.cos(a),Math.tan(a),Math.cos(a*.54),lamp.intensity*power,warm],k);
  }
  uniforms.plantLights={value:texture(lightData,3,fixtures.length,three.FloatType)};
  const white=texture(new Uint8Array([255,255,255,255]),1,1);
  uniforms.plantRadiometry={value:white};uniforms.plantCells={value:white};uniforms.plantShadows={value:white};
  let request, retryAt=0;
  function prepare(){
    if(request||Date.now()<retryAt||abort.signal.aborted)return request;
    request=readField(fixtures).then(data=>{
      if(abort.signal.aborted)return;
      const cells=texture(data.cells,grid.size[0]*2,grid.size[1]*grid.size[2],three.FloatType);
      const shadows=texture(data.depth,data.cols*data.tile/2,data.rows*data.tile);
      const map=texture(data.radiometry,512,512);
      map.minFilter=map.magFilter=three.LinearFilter;
      renderer.initTexture(map);
      uniforms.plantRadiometry.value=map;
      uniforms.plantRadiometryReady.value=1;
      renderer.initTexture(uniforms.plantLights.value);
      renderer.initTexture(cells);
      renderer.initTexture(shadows);
      uniforms.plantCells.value=cells;uniforms.plantShadows.value=shadows;
      uniforms.plantShadowTile.value=data.tile;
    }).catch(err=>{if(abort.signal.aborted)return;request=null;retryAt=Date.now()+60000;console.warn("厂区夜间阴影加载失败",err);});
    return request;
  }
  function install(root, transient = false){
    if(!root||known.has(root))return;
    known.add(root);
    const district=!!root.userData.districtLighting;
    const reflection=nightReflection(district);
    const temporaryMaterials = transient ? new Set() : null;
    root.traverse(node=>{
      if(!node.isMesh)return;
      for(const visible of Array.isArray(node.material)?node.material:[node.material]){
        const mat = sectionMaterialSource(visible);
        if (mat !== visible) visible.needsUpdate = true;
        if(!mat?.isMeshStandardMaterial || hooks.has(mat) || temporaryMaterials?.has(mat))continue;
        if(district&&(mat.metalness<.03||["warm","white","beacon"].includes(mat.name)))continue;
        const instanceSafe = !Object.hasOwn(mat, "onBeforeCompile") && !Object.hasOwn(mat, "customProgramCacheKey");
        const old=mat.onBeforeCompile,oldKey=mat.customProgramCacheKey,base=oldKey.call(mat),glass=/Solar control glazing/i.test(mat.name);
        const brushed=/aluminium cladding|brushed.*stainless|insulation jacket|aluminium panel|stainless cladding|steel skin|metal lagging/i.test(mat.name);
        function compile(shader,renderer){
          old.call(this,shader,renderer);
          Object.assign(shader.uniforms,uniforms);
          if(brushed)shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,clamp(roughnessFactor*.66,.18,.50),plantNight);');
          shader.fragmentShader=fieldDefinitions+'\n'+shader.fragmentShader
            .replace('#include <lights_fragment_begin>',district?'#include <lights_fragment_begin>':directLighting+'\n'+fieldLighting)
            .replace('#include <lights_fragment_end>',(mat.envMap?'radiance*=mix(1.,.11,plantNight); iblIrradiance*=mix(1.,.15,plantNight);\n':'')+reflection+'\n#include <lights_fragment_end>'+(glass?'\n'+windowLighting:''));
        }
        // Keep the GLB, district contact map, wind and growth shader hooks composable.
        const key = () => base+(district?'/district-reflections':'/plant-work-lamps')+(glass?'/windows':'')+(brushed?'/brushed':'')+(mat.envMap?'/probe':'');
        mat.onBeforeCompile=compile;mat.customProgramCacheKey=key;
        mat.needsUpdate=true;
        // Illustration materials are disposed with their section. Only keep restoration
        // hooks for the materials that belong to the persistent plant.
        if (temporaryMaterials) temporaryMaterials.add(mat);
        else hooks.set(mat,{old,oldKey,compile,key,instanceSafe});
      }
    });
  }
  function canInstance(material) {
    const patch = hooks.get(material);
    return !!patch?.instanceSafe && material.onBeforeCompile === patch.compile && material.customProgramCacheKey === patch.key;
  }
  return {install,prepare,canInstance,setAmount(amount){uniforms.plantNight.value=amount;},dispose(){
    abort.abort();
    for(const [mat,{old,oldKey,compile}] of hooks) if(mat.onBeforeCompile===compile){
      mat.onBeforeCompile=old;mat.customProgramCacheKey=oldKey;mat.needsUpdate=true;
    }
    for(const tex of owned)tex.dispose();hooks.clear();
  }};
}


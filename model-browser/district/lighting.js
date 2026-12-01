import {sectionMaterialSource} from '../../equipment-internals.js';

const asset = name => new URL('./textures/'+name,import.meta.url);

async function responseFor(name,signal) {
  const response = await fetch(asset(name),{signal});
  if (!response.ok) throw Error(name+' '+response.status);
  return response;
}
export async function imageTexture(three,name,signal,flipY) {
  const response = await responseFor(name,signal);
  const bitmap = await createImageBitmap(await response.blob(),{imageOrientation:flipY?'flipY':'none',colorSpaceConversion:'none',premultiplyAlpha:'none'});
  const texture = new three.Texture(bitmap);
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}
async function unpack(name,signal) {
  const response = await responseFor(name,signal);
  const bytes = await response.arrayBuffer();
  const signature = new Uint8Array(bytes,0,2);
  if (signature[0] !== 31 || signature[1] !== 139) return bytes;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
function radiance(three,rgba,width,height,mapping) {
  const texture = new three.DataTexture(rgba,width,height,three.RGBAFormat,three.HalfFloatType);
  texture.mapping=mapping;
  texture.colorSpace=three.LinearSRGBColorSpace;
  texture.magFilter=texture.minFilter=three.LinearFilter;
  texture.generateMipmaps=false;
  texture.needsUpdate=true;
  return texture;
}
function probe(three,data) {
  const values=new Uint16Array(data),width=values[0],height=values[1];
  if (!width || !height || values.length!==2+width*height*3) throw Error('Invalid park reflection map');
  const rgba=new Uint16Array(width*height*4);
  for(let i=2,j=0;i<values.length;i+=3,j+=4){
    rgba[j]=values[i];rgba[j+1]=values[i+1];rgba[j+2]=values[i+2];rgba[j+3]=0x3c00;
  }
  return radiance(three,rgba,width,height,three.CubeUVReflectionMapping);
}
function skyTexture(three,data) {
  const rgb=new Uint8Array(data),rgba=new Uint16Array(rgb.length);
  if(rgb.length!==256*128*4)throw Error('Invalid park sky');
  for(let i=0;i<rgb.length;i+=4){
    const scale=2**(rgb[i+3]-128)/255;
    for(let k=0;k<3;k++)rgba[i+k]=three.DataUtils.toHalfFloat(rgb[i+k]*scale);
    rgba[i+3]=0x3c00;
  }
  return radiance(three,rgba,256,128,three.EquirectangularReflectionMapping);
}
// The fixed probe for the BD vessels is packed in the same half-float RGB layout as the park probes.
export async function readSampleReflection(three) {
  return probe(three, await unpack("bd-reflection.bin"));
}
export async function readLighting(three,signal) {
  const [daylight,west,east,sky,contact] = await Promise.all([
    ...['daylight.bin','west.bin','east.bin','sky.bin'].map(name=>unpack(name,signal)),
    imageTexture(three,'contact.png',signal,false)
  ]);
  contact.generateMipmaps=false;
  contact.minFilter=contact.magFilter=three.LinearFilter;
  return {ambient:probe(three,daylight),west:probe(three,west),east:probe(three,east),sky:skyTexture(three,sky),contact};
}
function addContact(material,map,weight) {
  const previous=material.onBeforeCompile,previousKey=material.customProgramCacheKey,key=previousKey.call(material);
  material.onBeforeCompile=function(shader,renderer) {
    previous.call(this,shader,renderer);
    shader.uniforms.parkContact={value:map};
    shader.uniforms.parkContactWeight=weight;
    shader.vertexShader='varying vec3 vParkSurface;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
      vec4 foot=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        foot=instanceMatrix*foot;
      #endif
      vParkSurface=(modelMatrix*foot).xyz;`);
    shader.fragmentShader='varying vec3 vParkSurface;uniform sampler2D parkContact;uniform float parkContactWeight;\n'+
      shader.fragmentShader.replace('#include <aomap_fragment>',`#include <aomap_fragment>
      vec2 uvContact=vec2(vParkSurface.x/520.+.5,.5-vParkSurface.z/384.);
      float occlusion=texture2D(parkContact,uvContact).r*(1.-smoothstep(.22,2.8,vParkSurface.y))*parkContactWeight;
      reflectedLight.indirectDiffuse*=1.-occlusion;
      reflectedLight.indirectSpecular*=1.-.4*occlusion;`);
  };
  material.customProgramCacheKey=()=>key+'/park-contact'+(material.envMap?'/probe':'');
  material.needsUpdate=true;
  return ()=>{material.onBeforeCompile=previous;material.customProgramCacheKey=previousKey;material.needsUpdate=true};
}
export function useParkLighting(three,viewer) {
  const {root,scene,renderer,lighting:{sun,hemisphere}}=viewer;
  const baseline={sky:scene.background,ambient:scene.environment,fog:scene.fog,background:scene.backgroundIntensity,
    environment:scene.environmentIntensity,tone:renderer.toneMapping,exposure:renderer.toneMappingExposure,
    sun:sun.color.clone(),sunIntensity:sun.intensity,fill:hemisphere.color.clone(),ground:hemisphere.groundColor.clone(),fillIntensity:hemisphere.intensity};
  const originalDirection=sun.position.clone().sub(sun.target.position).normalize();
  const dayDirection=new three.Vector3(-.85,.73,.29).normalize();
  const haze=new three.Fog(0x96a6ab,460,1370);
  const weight={value:0}, metals=[], restore=[];
  let images, texturesChanged=false;
  function installImages(loaded) {
    images=loaded;
    texturesChanged=true;
    const coverage=new Map();
    root.traverse(mesh=>{
      if(!mesh.isMesh||!mesh.userData.physicsBox)return;
      const box=mesh.userData.physicsBox,area=box.max.x+box.min.x<50?0:1;
      for(const visible of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
        const material=sectionMaterialSource(visible);
        if(!material?.isMeshStandardMaterial)continue;
        if(!coverage.has(material))coverage.set(material,[0,0]);
        coverage.get(material)[area]++;
      }
    });
    for(const [material,zones] of coverage){
      if(/concrete|gravel|paving|asphalt|plinth|court|apron|green verge|vessel base fittings|structural steel|painted tanks|shell coating|galvanized structure/i.test(material.name)){
        restore.push(addContact(material,images.contact,weight));
      }
      if(!material.envMap&&/brushed.*stainless|weathered aluminium|aluminium panel|galvanized grey structural steel|dark galvanized structure|cladding seams/i.test(material.name)){
        metals.push({material,map:zones[0]>=zones[1]?images.west:images.east,intensity:material.envMapIntensity});
      }
    }
  }
  // A deep link can already be showing a cutaway when the reflection maps finish loading.
  function refreshSectionMaterials() {
    const equipment = viewer.equipment;
    if (!equipment?.sectionRoot) return;
    const entry = equipment.entries.get(equipment.snapshot().tag);
    for (const mesh of entry.inspectionMeshes) {
      for (const visible of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const source = sectionMaterialSource(visible);
        if (visible === source) continue;
        visible.envMap = source.envMap;
        visible.envMapIntensity = source.envMapIntensity;
        visible.needsUpdate = true;
      }
    }
  }
  let applied=false,lastView='';
  function sync(exterior,view) {
    if (exterior!==applied || texturesChanged) {
      texturesChanged=false;
      applied=exterior;weight.value=exterior?.66:0;
      scene.background=exterior && images ? images.sky : baseline.sky;
      scene.environment=exterior && images ? images.ambient : (viewer.baseEnvironment ?? baseline.ambient);
      scene.backgroundIntensity=exterior?.82:baseline.background;
      scene.environmentIntensity=exterior?.90:baseline.environment;
      scene.fog=exterior?haze:baseline.fog;
      renderer.toneMapping=exterior?three.NeutralToneMapping:baseline.tone;
      renderer.toneMappingExposure=exterior?1.21:baseline.exposure;
      if(exterior){sun.color.set(0xfff2dd);hemisphere.color.set(0xd5e8ff);hemisphere.groundColor.set(0xac9e89)}
      else{sun.color.copy(baseline.sun);hemisphere.color.copy(baseline.fill);hemisphere.groundColor.copy(baseline.ground)}
      sun.intensity=exterior?3.85:baseline.sunIntensity;
      hemisphere.intensity=exterior?.86:baseline.fillIntensity;
      for(const {material,map,intensity} of metals){material.envMap=exterior?map:null;material.envMapIntensity=exterior?1.12:intensity;material.needsUpdate=true}
      refreshSectionMaterials();
      if(!exterior)sun.position.copy(sun.target.position).addScaledVector(originalDirection,650);
      lastView='';
    }
    if(exterior&&view!==lastView){
      sun.position.copy(sun.target.position).addScaledVector(dayDirection,650);
      sun.shadow.needsUpdate=true;lastView=view;
    }
  }
  return {installImages,sync,dispose(){sync(false,'');restore.forEach(fn=>fn());for(const t of Object.values(images || {})){t.dispose();t.image?.close?.()}}};
}

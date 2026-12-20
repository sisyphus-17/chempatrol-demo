import {buildPark} from './site.js';
import {districtMotion} from './mobility.js';
import {imageTexture} from './lighting.js';
import {buildRefinery,openExtension} from './refinery.js';
import {watchPlacedModels} from '../../industrial-work-light.js';

function swayVegetation(root,park) {
  const clock={value:0},materials=new Set(),release=[];
  function prepare(mesh) {
    if(!mesh.isMesh)return;
    const material=mesh.material;
    if(!material||materials.has(material))return;
    const type=mesh.geometry.userData.sway || (/foliage|leaf canopy/i.test(material.name)?'crown':'');
    if(!type)return;
    materials.add(material);
    const old=material.onBeforeCompile,oldKey=material.customProgramCacheKey,key=oldKey.call(material);
    material.onBeforeCompile=function(shader,renderer){
      old.call(this,shader,renderer);
      shader.uniforms.uParkWind=clock;
      shader.vertexShader='uniform float uParkWind;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        vec4 leaf=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          leaf=instanceMatrix*leaf;
        #endif
        vec3 branch=(modelMatrix*leaf).xyz;
        float strength=(1.-smoothstep(95.,170.,distance(cameraPosition,branch)))*
          ${type==='reed'?'max(0.,position.y)*.124':'clamp(branch.y,0.,12.)*.0175'};
        float wind=sin(uParkWind*1.12+branch.x*.126+branch.z*.077)+.29*sin(uParkWind*2.05+branch.z*.271);
        mvPosition.xyz+=mat3(viewMatrix)*vec3(wind*strength,0.,wind*strength*.43);
        gl_Position=projectionMatrix*mvPosition;`);
    };
    material.customProgramCacheKey=()=>key+'/park-wind/'+type;
    material.needsUpdate=true;
    release.push(()=>{material.onBeforeCompile=old;material.customProgramCacheKey=oldKey;material.needsUpdate=true});
  }
  root.traverse(prepare);park.traverse(prepare);
  return {clock,dispose:()=>release.forEach(fn=>fn())};
}

function collectResources(root) {
  const geometries=new Set(),materials=new Set(),textures=new Set(),instances=[];
  root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    if(mesh.isInstancedMesh)instances.push(mesh);
    geometries.add(mesh.geometry);
    for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(materials.has(material))continue;
      materials.add(material);
      for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
    }
  });
  return {geometries,materials,textures,instances};
}

export async function openPark(three,viewer,signal) {
  // Return control to the browser between independent geometry batches.
  let sliceStart=performance.now();
  async function checkpoint() {
    signal.throwIfAborted();
    if(performance.now()-sliceStart<5)return;
    await new Promise(resolve=>setTimeout(resolve,0));
    signal.throwIfAborted();
    sliceStart=performance.now();
  }
  const grass=await imageTexture(three,'grass.webp',signal,true);
  if(signal.aborted){grass.dispose();grass.image.close();return null}
  grass.colorSpace=three.SRGBColorSpace;
  grass.wrapS=grass.wrapT=1000;
  grass.anisotropy=Math.min(4,viewer.renderer.capabilities.getMaxAnisotropy());
  let api,base;
  try {
    viewer.renderer.initTexture(grass);
    await checkpoint();
    const [park,file]=await Promise.all([
      buildPark(three,viewer.root,viewer.renderer,grass,checkpoint),
      openExtension(signal)
    ]);
    api=park;
    api.outside.userData.shadowFocus=viewer.controls?.target;
    base=await buildRefinery(three,api.outside,viewer,file,checkpoint);
    await checkpoint();
  } catch(error) {
    grass.dispose();grass.image.close();throw error;
  }
  const stopWatching=watchPlacedModels(viewer.scene,base.illuminate);
  const traffic=districtMotion(api),water=api.outside.getObjectByName('Stormwater channel surface').material.normalMap;
  const shared=collectResources(viewer.root),owned=collectResources(api.outside);
  const wind=swayVegetation(viewer.root,api.outside);
  const replaced=['Far_background_ground','Site_500x360m_2'].map(name=>viewer.root.getObjectByName(name)).filter(Boolean);
  for(const name of ['Loading_vehicle_1','Electrical_maintenance_van']){
    const parked=viewer.root.getObjectByName(name);
    for(const mesh of parked?.children??[])if(mesh.isMesh&&!/paving|road marking/i.test(mesh.material.name))replaced.push(mesh);
  }
  let arrivalTime,age=-1,disposed=false;
  api.outside.updateWorldMatrix(true,true);
  function sync(time,focused) {
    api.outside.visible=!focused;
    if(focused)return false;
    // The native material/visibility pass runs first, including cuts, roofs and floors.
    for(const mesh of replaced)mesh.visible=false;
    for(const [roof,skin] of api.roofs)skin.visible=roof.visible;
    // Start this visit with the shuttle approaching its stop. Pause and resume
    // follow the platform's existing production clock across all camera changes.
    arrivalTime??=time;
    const elapsed=Math.max(0,time-arrivalTime);
    if(elapsed===age)return false;
    age=elapsed;traffic.update(elapsed,viewer.camera);wind.clock.value=elapsed;
    water.offset.set(-(elapsed*.036%1),(elapsed*.008)%1);
    return true;
  }
  function dispose() {
    if(disposed)return;disposed=true;
    stopWatching();viewer.scene.remove(api.outside);wind.dispose();base.dispose();
    owned.instances.forEach(mesh=>mesh.dispose());
    for(const key of ['materials','geometries','textures'])for(const value of owned[key]){
      if(shared[key].has(value))continue;
      value.dispose();if(key==='textures')value.image?.close?.();
    }
  }
  function syncView() {
    base.update(viewer.camera,viewer.camera.userData.baseLights||0);
  }
  return {root:api.outside,sync,syncView,dispose};
}

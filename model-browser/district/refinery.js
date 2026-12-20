import {extensionLighting} from "./refinery-lights.js";
import {sectionMaterialSource} from "../../equipment-internals.js";
// The original campus GLB keeps all pick IDs and motion controllers. This is the
// Blender-authored extension only, expressed in the same metres and orientation.
const url=new URL("../../assets/xigu-extension.glb.gz",import.meta.url);

export async function openExtension(signal){
  const response=await fetch(url,{signal});
  if(!response.ok)throw Error("厂区扩展模型载入失败 "+response.status);
  let raw=await response.arrayBuffer();
  if(new Uint8Array(raw)[0]===31){
    raw=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }
  const header=new DataView(raw);
  if(header.getUint32(0,true)!==0x46546c67||header.getUint32(4,true)!==2||header.getUint32(8,true)!==raw.byteLength)
    throw Error("厂区扩展模型格式错误");
  const length=header.getUint32(12,true);
  const gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,20,length)));
  return {raw,gltf,start:28+length};
}

// publish.py emits tightly packed, indexed primitives. Use the host viewer's
// existing Three.js objects so both the main panel and iframe share its renderer.
function geometry(T,file,primitive){
  const {raw,gltf,start}=file;
  function buffer(index,ArrayType,stride){
    const acc=gltf.accessors[index];
    const view=gltf.bufferViews[acc.bufferView];
    const data=new ArrayType(raw,start+view.byteOffset,acc.count*stride);
    return new T.BufferAttribute(data,stride,!!acc.normalized);
  }
  const attrs=primitive.attributes;
  const g=new T.BufferGeometry();
  g.setAttribute("position",buffer(attrs.POSITION,Float32Array,3));
  g.setAttribute("normal",buffer(attrs.NORMAL,Float32Array,3));
  if(attrs.COLOR_0!=null)g.setAttribute("color",buffer(attrs.COLOR_0,Uint8Array,4));
  if(attrs.TEXCOORD_0!=null)g.setAttribute("uv",buffer(attrs.TEXCOORD_0,Float32Array,2));
  g.setIndex(buffer(primitive.indices,gltf.accessors[primitive.indices].componentType===5123?Uint16Array:Uint32Array,1));
  g.computeBoundingSphere();
  return g;
}

function contactShadows(T,rows){
  const size=48,pixels=new Uint8Array(size*size*4).fill(255);
  for(let z=0;z<size;z++)for(let x=0;x<size;x++){
    const d=Math.hypot(x+.5-size/2,z+.5-size/2)/(size/2);
    pixels[4*(z*size+x)+3]=Math.round(155*Math.max(0,1-d*d)**2);
  }
  const map=new T.DataTexture(pixels,size,size);
  map.magFilter=map.minFilter=1006;map.needsUpdate=true;
  const material=new T.MeshBasicMaterial({map,color:0,transparent:true,depthWrite:false});
  const spots=new T.InstancedMesh(new T.PlaneGeometry(1,1),material,rows.length);
  const matrix=new T.Object3D();
  rows.forEach(([x,z,w,d,y,angle],i)=>{
    matrix.position.set(x,y,z);matrix.scale.set(w,d,1);
    matrix.rotation.set(-Math.PI/2,angle,0,"YXZ");matrix.updateMatrix();
    spots.setMatrixAt(i,matrix.matrix);
  });
  spots.name="装置基础 · 接触阴影";
  spots.userData.buildPhase="ground";
  spots.computeBoundingSphere();
  return spots;
}

function campusFinishes(T,core,materials){
  const installed=new Map();
  core.traverse(mesh=>{
    if(!mesh.isMesh)return;
    for(const part of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      const mat=sectionMaterialSource(part);
      if(mat.isMeshStandardMaterial)installed.set(mat.name,mat);
    }
  });
  return materials.map(({name,pbrMetallicRoughness:surface})=>{
    // Keep the original texture objects on the GPU. The extension has its own
    // light field, and does not inherit clipping, highlights or selection state.
    if(installed.has(name)){
      const mat=installed.get(name).clone();
      mat.vertexColors=false;
      mat.clippingPlanes=null;
      return mat;
    }
    if(surface.baseColorTexture)throw Error("原厂材质未加载 "+name);
    return new T.MeshStandardMaterial({
      name,vertexColors:true,metalness:surface.metallicFactor,roughness:surface.roughnessFactor
    });
  });
}

function repeatedEquipment(T,file,root,part,rows,finishes){
  const {proxy,source=part.name}=part.extras;
  // The full and distant meshes share the original vertex buffers. The body,
  // platforms and pipework stay in the scene as weld details come into view.
  const shared=new Set((file.gltf.meshes[proxy]||part).primitives.map(p=>p.indices));
  const body=[],seams=[],envelope=new T.Sphere();
  for(const prim of part.primitives){
    const main=shared.has(prim.indices),group=main?body:seams;
    const mesh=new T.InstancedMesh(geometry(T,file,prim),finishes[prim.material],rows.length);
    mesh.name=source+" · "+(part.extras.level===4?"支架":main?"本体":"焊缝")+" · "+mesh.material.name;
    mesh.castShadow=mesh.receiveShadow=true;
    if(group.length)mesh.instanceMatrix=group[0].instanceMatrix;
    envelope.union(mesh.geometry.boundingSphere);
    group.push(mesh);root.add(mesh);
  }
  const matrix=new T.Matrix4();
  const bounds=rows.map((row,i)=>{
    body[0].instanceMatrix.array.set(row.matrix,i*16);
    return envelope.clone().applyMatrix4(matrix.fromArray(row.matrix));
  });
  // Keep the complete build bounds before camera culling compacts the instance
  // buffers. Welds can be entirely out of view when a replay starts.
  if(seams.length)seams[0].instanceMatrix.array.set(body[0].instanceMatrix.array);
  for(const mesh of [...body,...seams])mesh.computeBoundingBox();
  for(const mesh of body)mesh.computeBoundingSphere();
  if(rows.length===1&&!seams.length)return;
  for(const mesh of seams)mesh.visible=false;
  const active=new Uint8Array(rows.length).fill(1);
  function refresh(group,level){
    if(!group.length)return;
    const data=group[0].instanceMatrix;
    let count=0;
    for(let i=0;i<rows.length;i++){
      if(active[i]>=level)data.array.set(rows[i].matrix,16*count++);
    }
    data.needsUpdate=true;
    for(const mesh of group){
      mesh.count=count;
      mesh.visible=count>0;
      if(mesh.visible)mesh.computeBoundingSphere();
    }
  }
  return (camera,frustum,scale)=>{
    let changed=false;
    for(let i=0;i<rows.length;i++){
      const sphere=bounds[i],range=sphere.distanceToPoint(camera.position);
      // Keep nearby off-camera equipment for the moving daylight shadow map.
      const visible=range<210||frustum.intersectsSphere(sphere);
      const fine=seams.length&&range*scale<(active[i]===2?185:161);
      const next=visible?(fine?2:1):0;
      if(next!==active[i]){changed=true;active[i]=next;}
    }
    if(!changed)return;
    refresh(body,1);
    refresh(seams,2);
  };
}

export async function buildRefinery(T,parent,viewer,file,checkpoint){
  const {meshes,materials,nodes,asset}=file.gltf;
  const finishes=campusFinishes(T,viewer.root,materials);
  const root=new T.Group();
  root.name="炼化基地 · 扩展示意";
  root.userData.districtLighting=true;
  root.userData.buildPhase="refinery";
  root.userData.quantities=asset.extras.quantities;
  parent.userData.vents=asset.extras.vents;
  const details=[],equip=[];
  for(const [i,part] of meshes.entries()){
    const {level}=part.extras;
    if(level===3)continue;
    await checkpoint();
    if(level===2||level===4){
      const update=repeatedEquipment(T,file,root,part,nodes.filter(node=>node.mesh===i),finishes);
      if(update)equip.push(update);
    }else{
      const primitive=part.primitives[0];
      const mesh=new T.Mesh(geometry(T,file,primitive),finishes[primitive.material]);
      mesh.name=part.name;
      if(part.name==="河谷 · paint")mesh.userData.buildPhase="base";
      else if(file.gltf.accessors[primitive.attributes.POSITION].max[1]<=1)mesh.userData.buildPhase="ground";
      mesh.castShadow=mesh.receiveShadow=!["warm","white","beacon"].includes(mesh.material.name);
      if(level===1)details.push(mesh);
      root.add(mesh);
    }
  }
  root.add(contactShadows(T,asset.extras.shadows));
  const ground=["Park terrain","Distant park ground"].map(name=>parent.getObjectByName(name).material);
  const lighting=extensionLighting(T,file,root,[...finishes,...ground],viewer.renderer.domElement);
  parent.userData.buildLighting=lighting.buildLighting;
  parent.add(root);
  const previous=new T.Vector3(Infinity,Infinity,Infinity);
  const frustum=new T.Frustum(),projection=new T.Matrix4(),lastProjection=new T.Matrix4();
  let lightLevel=-1;
  const tones={window:[0xffdda8,.37],warm:[0xffb867,2.4],white:[0xc8eaff,2.1],beacon:[0xff3521,2.8]};
  function update(camera,lights){
    if(previous.distanceToSquared(camera.position)>4){
      previous.copy(camera.position);
      for(const mesh of details){
        const {center,radius}=mesh.geometry.boundingSphere;
        mesh.visible=center.distanceToSquared(previous)<(radius+460)**2;
      }
    }
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(!projection.equals(lastProjection)){
      lastProjection.copy(projection);
      frustum.setFromProjectionMatrix(projection,camera.coordinateSystem,camera.reversedDepth);
      const scale=Math.max(.29,Math.min(1,2.35/camera.projectionMatrix.elements[5]));
      for(const show of equip)show(camera,frustum,scale);
    }
    lighting.update(lights,camera);
    if(lightLevel===lights)return;
    lightLevel=lights;
    for(const mat of finishes){
      const [color,power]=tones[mat.name]||[0x1c2d48,.095];
      mat.emissive.setHex(color);
      mat.emissiveIntensity=lights*power;
    }
  }
  return {root,update,illuminate:lighting.illuminate,dispose:lighting.dispose};
}

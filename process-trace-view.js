// Positions in the register are Z-up. The rendered campus is Y-up.
export function createTraceView({three, root, scene, camera, controls, renderer, vehicles, connections}) {
  const {Box3, Vector3, Raycaster} = three;
  const registered = new Set(connections.flatMap(c => [c.source, c.target]));
  const lines = new Map(), bodies = new Map(), parts = [], owners = new Map();
  const point = p => new Vector3(p[0],p[2],-p[1]);
  const raycaster = new Raycaster(), hit = new Vector3(), corridor = new Box3();
  const previousEye = new Vector3(Infinity,Infinity,Infinity);
  let usualMinDistance;
  let active = null, clearSight = true, district = null, scenery = [], blockers = [], moving = [];
  function index(node, external = false) {
    const records = [];
    node?.updateWorldMatrix(true,true);
    node?.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry) return;
      const local = mesh.isInstancedMesh ? mesh : mesh.geometry;
      if (!local.boundingBox) local.computeBoundingBox();
      const box = !external && mesh.userData.physicsBox || local.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      if (box.isEmpty()) return;
      const record = {mesh, box};
      records.push(record);
      if (external) return;
      for (let o=mesh; o && o!==root; o=o.parent) {
        if (lines.has(o)) { owners.set(mesh,{link:lines.get(o)}); break; }
        if (!registered.has(o.name)) continue;
        const body=bodies.get(o.name) || {box:new Box3(), meshes:new Set()};
        body.box.union(box); body.meshes.add(mesh); bodies.set(o.name,body);
        owners.set(mesh,{tag:o.name}); break;
      }
    });
    return records;
  }
  for (const [i,c] of connections.entries()) {
    const node=root.getObjectByName('LINE_'+String(i).padStart(3,'0')+'_'+c.source+'_'+c.target);
    if (node) lines.set(node,c);
  }
  parts.push(...index(root));
  function bodySamples(box) {
    const samples=[];
    for (const x of [.14,.5,.86]) for (const y of [.16,.51,.86]) for (const z of [.17,.83]) {
      samples.push(new Vector3(
        box.min.x+(box.max.x-box.min.x)*x,box.min.y+(box.max.y-box.min.y)*y,box.min.z+(box.max.z-box.min.z)*z));
    }
    return samples;
  }
  function configure(tag, link, route, hide) {
    const main = bodies.get(tag); if (!main) { reset(); return null; }
    const bounds=main.box.clone(), protectedMeshes=new Set(main.meshes), samples=bodySamples(main.box);
    const piping=(link?.points || []).map(point);
    if (route && link) {
      const other=bodies.get(link.source===tag?link.target:link.source);
      if (other) {
        bounds.union(other.box);samples.push(...bodySamples(other.box));
        for(const mesh of other.meshes)protectedMeshes.add(mesh);
      }
      for (const [i,p] of piping.entries()) {
        bounds.expandByPoint(p); samples.push(p);
        if (!i) continue;
        const a=piping[i-1], n=Math.ceil(a.distanceTo(p)/4);
        for(let k=1;k<n;k++)samples.push(new Vector3().lerpVectors(a,p,k/n));
      }
    } else if(piping.length) {
      const end=link.source===tag?piping[0]:piping.at(-1);
      samples.push(end);bounds.expandByPoint(end);
    }
    for(const [node,c] of lines) {
      if(route ? c!==link : c.source!==tag && c.target!==tag)continue;
      node.traverse(m=>{if(m.isMesh)protectedMeshes.add(m)});
    }
    const center=bounds.getCenter(new Vector3()), size=bounds.getSize(new Vector3());
    let bearing=new Vector3(.87,.62,1).normalize();
    if(route && piping.length>1){
      const axis=piping.at(-1).clone().sub(piping[0]);
      if(Math.hypot(axis.x,axis.z)>1){
        bearing.set(-axis.z,0,axis.x).normalize();if(bearing.z<0)bearing.negate();
        bearing.y=.9;bearing.normalize();
      }
    }
    const right=new Vector3().crossVectors(camera.up,bearing).normalize(),up=new Vector3().crossVectors(bearing,right);
    const ty=Math.tan(camera.fov*Math.PI/360)*.67,tx=ty*camera.aspect;
    let distance=7;
    for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
      const delta=new Vector3(x,y,z).sub(center);
      distance=Math.max(distance,delta.dot(bearing)+Math.max(Math.abs(delta.dot(right))/tx,Math.abs(delta.dot(up))/ty));
    }
    if(!active && controls){usualMinDistance=controls.minDistance;controls.minDistance=Math.min(usualMinDistance,2);}
    active={samples,protectedMeshes,extent:new Box3().setFromPoints(samples),margin:Math.min(1.5,Math.max(.35,Math.min(size.x,size.z)*.07))};
    previousEye.set(Infinity,Infinity,Infinity);clearSight=hide;renderer.shadowMap.needsUpdate=true;
    return {target:center,position:center.clone().addScaledVector(bearing,distance)};
  }
  const ray=new Raycaster().ray, expanded=new Box3(), movingBox=new Box3();
  function obscures(box, sightlines) {
    if (box.max.y < .85 || !corridor.intersectsBox(box)) return false;
    expanded.copy(box).expandByScalar(active.margin);
    if(expanded.containsPoint(camera.position))return true;
    for (const {dir, distance} of sightlines) {
      ray.set(camera.position,dir);
      if(ray.intersectBox(expanded,hit) && hit.distanceToSquared(ray.origin)<distance)return true;
    }
    return false;
  }
  function updateBlockers() {
    const park=district?.parent===scene ? district : scene.children.find(o=>o.name==='Industrial park setting');
    if(park!==district){district=park;scenery=index(park,true);previousEye.x=Infinity;}
    // Reuse the mask while the observer is still. Camera rotation about a fixed eye does not change a sightline.
    if(previousEye.distanceToSquared(camera.position)>.0025){
      previousEye.copy(camera.position);
      corridor.copy(active.extent).expandByPoint(camera.position).expandByScalar(active.margin);
      const rays=active.samples.map(p=>{const dir=p.clone().sub(camera.position);return {distance:dir.lengthSq(),dir:dir.normalize()}});
      active.rays=rays;blockers=[];
      for(const group of [parts,scenery])for(const {mesh,box} of group){
        if(!active.protectedMeshes.has(mesh)&&obscures(box,rays))blockers.push(mesh);
      }
    }
    moving=[];
    // Production vehicles move independently of the observer. Only their compact models need a live bound.
    for(const obj of vehicles){
      if(!obj.visible)continue;
      if(obscures(movingBox.setFromObject(obj),active.rays))moving.push(obj);
    }
  }
  function render(draw) {
    if(!active)return draw();
    if(clearSight)updateBlockers();
    // Hide only for this draw so layer switches, model snapshots and other views keep their own visibility.
    const hidden=[];
    try {
      const box=scene.children.find(o=>o.type==="Box3Helper");
      if(box?.visible){box.visible=false;hidden.push(box);}
      if(clearSight)for(const list of [blockers,moving])for(const obj of list)if(obj.visible){obj.visible=false;hidden.push(obj);}
      return draw();
    } finally {for(const obj of hidden)obj.visible=true;}
  }
  function pick(x,y) {
    const rect=renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera({x:2*(x-rect.left)/rect.width-1,y:1-2*(y-rect.top)/rect.height},camera);
    return render(()=>{
      const candidates=[];
      for(const {mesh,box} of parts)if(mesh.visible && raycaster.ray.intersectsBox(box))candidates.push(mesh);
      const contact=raycaster.intersectObjects(candidates,false).find(({object})=>{
        if(!object.isMesh)return false;
        for(let o=object;o;o=o.parent)if(!o.visible)return false;
        return true;
      });
      return contact ? owners.get(contact.object) : null;
    });
  }
  function setClearSight(on){clearSight=on;renderer.shadowMap.needsUpdate=true;}
  function reset(){if(active && controls)controls.minDistance=usualMinDistance;active=null;blockers=[];moving=[];renderer.shadowMap.needsUpdate=true;}
  return {configure,render,pick,setClearSight,reset,get active(){return !!active}};
}

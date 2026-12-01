// Temporary construction marks use the model's own geometry and surveyed pipe routes.
// The effect owns its shaders and ribbons. The wire meshes borrow shared GLB geometry.
function structureOutlines(three, groups, parent) {
  const layers = [];
  for (const group of groups.values()) {
    if (!["frame","equipment","roof"].includes(group.phase)) continue;
    const candidates = [];
    for (const mesh of group.meshes) {
      const box = mesh.userData.physicsBox;
      if (!mesh.visible || !box?.isBox3 || mesh.isSkinnedMesh || mesh.isInstancedMesh) continue;
      let owner = mesh.parent;
      while (owner && owner.visible) owner = owner.parent;
      if (owner) continue;
      const x = box.max.x-box.min.x, y = box.max.y-box.min.y, z = box.max.z-box.min.z;
      const triangles = (mesh.geometry.index?.count || mesh.geometry.attributes.position.count)/3;
      if (Math.max(x,y,z) < 9 || y < .5 || triangles > 18000) continue;
      candidates.push({mesh, weight: Math.max(x*y, x*z, y*z), triangles});
    }
    const material = new three.ShaderMaterial({
      wireframe: true, transparent: true, depthWrite: false,
      uniforms: {axis:{value:group.plane.normal.clone().negate()}, front:{value:0}, reach:{value:0}, opacity:{value:0}},
      vertexShader: `uniform vec3 axis; uniform float front; varying float ahead;
        void main(){vec4 world=modelMatrix*vec4(position,1.0);
          ahead=dot(world.xyz,axis)-front; gl_Position=projectionMatrix*viewMatrix*world;}`,
      fragmentShader: `uniform float reach; uniform float opacity; varying float ahead;
        void main(){
          if(ahead<-.18||ahead>reach)discard;
          float h=clamp(ahead/reach,0.,1.);
          float alpha=(1.-smoothstep(.05,1.,h))*opacity;
          gl_FragColor=vec4(mix(vec3(.12,.68,.70),vec3(.74,1.,.92),1.-smoothstep(0.,.28,h)),alpha);
          #include <colorspace_fragment>
        }`
    });
    const layer = new three.Group(), parents = new Set();
    let triangles = 0;
    for (const candidate of candidates.sort((a,b)=>b.weight-a.weight)) {
      const {mesh} = candidate;
      if (parents.has(mesh.parent) || triangles + candidate.triangles > 30000) continue;
      const wire = new three.Mesh(mesh.geometry, material);
      wire.matrixAutoUpdate = false;
      wire.matrix.copy(mesh.matrixWorld);
      wire.renderOrder = 3;
      wire.raycast = () => {};
      layer.add(wire);
      parents.add(mesh.parent);
      triangles += candidate.triangles;
      if (layer.children.length === 5) break;
    }
    if (!layer.children.length) { material.dispose(); continue; }
    parent.add(layer);
    layers.push({group, layer, material});
  }
  return {
    update(t) {
      for (const {group, layer, material} of layers) {
        layer.visible = t > group.start-.045 && t < group.end;
        if (!layer.visible) continue;
        const p = Math.max(0,(t-group.start)/(group.end-group.start));
        const span = group.high-group.low, uniforms = material.uniforms;
        uniforms.front.value = group.low+span*p*p*(3-2*p);
        uniforms.reach.value = Math.max(2.5,Math.min(15,span*.28));
        uniforms.opacity.value = .70*Math.min(1,(t-group.start+.045)/.045,(group.end-t)/.045);
      }
    },
    dispose() { for (const {material} of layers) material.dispose(); }
  };
}

function rackLights(three, groups, parent) {
  const lights = [];
  for (const group of groups.values()) {
    if (group.phase !== "pipes" || group.meshes[0].userData.layer !== "main_pipe_rack") continue;
    const {min,max} = group.bounds, eastWest = max.x-min.x > max.z-min.z;
    const material = new three.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: {axis:{value:new three.Vector3(eastWest?1:0,0,eastWest?0:-1)}, limits:{value:new three.Vector2(eastWest?min.x:-max.z,eastWest?max.x:-min.z)}, head:{value:0}},
      vertexShader: `uniform vec3 axis; uniform vec2 limits; varying float at;
        void main(){vec4 world=modelMatrix*vec4(position,1.);
          at=(dot(world.xyz,axis)-limits.x)/(limits.y-limits.x);
          gl_Position=projectionMatrix*viewMatrix*world;}`,
      fragmentShader: `uniform float head; varying float at;
        void main(){float tail=head-at;
          if(tail<0.||tail>.43)discard;
          float core=1.-smoothstep(.018,.105,tail);
          gl_FragColor=vec4(mix(vec3(.08,.76,.67),vec3(.85,1.,.9),core),smoothstep(0.,.016,tail)*(1.-smoothstep(.12,.43,tail))*.90);
          #include <colorspace_fragment>
        }`
    });
    const rack = new three.Group();
    for (const mesh of group.meshes) {
      if (!mesh.visible) continue;
      const light = new three.Mesh(mesh.geometry, material);
      light.matrixAutoUpdate=false;
      light.matrix.copy(mesh.matrixWorld);
      light.renderOrder=4;
      light.raycast=()=>{};
      rack.add(light);
    }
    parent.add(rack);
    lights.push({rack,material,start:group.end-.19});
  }
  return {
    update(t){for(const {rack,material,start} of lights){
      const value=(t-start)/(1-start)*1.43;
      rack.visible=value>0&&value<1.43;
      if(rack.visible)material.uniforms.head.value=value;
    }},
    dispose(){for(const {material} of lights)material.dispose();}
  };
}

function connectionLight(three, root, connections) {
  const routes = [];
  for (const [index, line] of connections.entries()) {
    if (!(line.points?.length >= 2)) continue;
    const name = "LINE_"+String(index).padStart(3,"0")+"_"+line.source+"_"+line.target;
    if (!root.getObjectByName(name)) continue;
    const points = line.points.map(([x,y,z])=>new three.Vector3(x,z,-y));
    const distance = [0];
    for (let i=1;i<points.length;i++) distance.push(distance[i-1]+points[i].distanceTo(points[i-1]));
    const length = distance.at(-1);
    if (length > 28) routes.push({points, distance, length});
  }
  const vertices=[], ends=[], corners=[], phase=[];
  const regions = new Map();
  let count = 0;
  for (const route of routes.sort((a,b)=>b.length-a.length)) {
    const {points,distance,length} = route, origin=points[0];
    const region=Math.floor(origin.x/55)+"/"+Math.floor(origin.z/55);
    if ((regions.get(region)||0)>=2) continue;
    regions.set(region,(regions.get(region)||0)+1);
    const start=.67+(count%5)*.027;
    for(let i=1;i<points.length;i++){
      if(distance[i]-distance[i-1]<.03)continue;
      for(const [along,side] of [[0,-1],[1,-1],[0,1],[0,1],[1,-1],[1,1]]){
        vertices.push(...points[i-1].toArray());
        ends.push(...points[i].toArray());
        corners.push(along,side);
        phase.push(distance[i-1+along]/length,start);
      }
    }
    if(++count===12) break;
  }
  if (!count) return null;
  const geometry=new three.BufferGeometry();
  for (const [name,data,size] of [["position",vertices,3],["segmentEnd",ends,3],["corner",corners,2],["routePhase",phase,2]])
    geometry.setAttribute(name,new three.Float32BufferAttribute(data,size));
  const material=new three.ShaderMaterial({
    transparent:true,depthWrite:false,side:three.DoubleSide,
    uniforms:{clock:{value:0},viewport:{value:new three.Vector2()}},
    vertexShader:`attribute vec3 segmentEnd; attribute vec2 corner,routePhase; uniform vec2 viewport;
      varying vec3 ribbon;
      void main(){
        vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.), b=projectionMatrix*modelViewMatrix*vec4(segmentEnd,1.);
        vec2 diff=(b.xy/b.w-a.xy/a.w)*viewport;
        vec2 side=vec2(-diff.y,diff.x)/max(length(diff),.001);
        gl_Position=mix(a,b,corner.x);
        gl_Position.xy+=side*corner.y*8.0/viewport*gl_Position.w;
        gl_Position.z-=.000045*gl_Position.w;
        ribbon=vec3(corner.y,routePhase);
      }`,
    fragmentShader:`uniform float clock; varying vec3 ribbon;
      void main(){
        float behind=(clock-ribbon.z)/.166-ribbon.y;
        if(behind<-.018||behind>.34)discard;
        float tail=smoothstep(-.018,.003,behind)*(1.-smoothstep(.02,.34,behind));
        float width=abs(ribbon.x), core=1.-smoothstep(.16,.48,width);
        float light=tail*(core+.28*(1.-smoothstep(.15,1.,width))*(1.-core));
        gl_FragColor=vec4(mix(vec3(.06,.64,.61),vec3(.87,1.,.91),core*(1.-smoothstep(.02,.24,behind))),light*.93);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new three.Mesh(geometry,material);
  mesh.frustumCulled=false; mesh.renderOrder=4; mesh.raycast=()=>{};
  return mesh;
}

export function createAssemblyEffects(three, scene, root, groups, connections, canvas) {
  const layer=new three.Group();
  layer.name="Construction_blueprint";
  const outlines=structureOutlines(three,groups,layer), racks=rackLights(three,groups,layer);
  const light=connectionLight(three,root,connections);
  if(light)layer.add(light);
  scene.add(layer);
  return {
    update(t){
      outlines.update(t);
      racks.update(t);
      if(light){
        light.visible=t>=.66;
        light.material.uniforms.clock.value=t;
        light.material.uniforms.viewport.value.set(canvas.clientWidth,canvas.clientHeight);
      }
    },
    dispose(){
      scene.remove(layer);
      outlines.dispose();
      racks.dispose();
      if(light){light.geometry.dispose();light.material.dispose();}
    }
  };
}

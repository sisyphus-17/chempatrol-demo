export function createActorParts(THREE) {
  const block=new THREE.BoxGeometry(1,1,1);
  const tyreShape=new THREE.CylinderGeometry(1,1,1,16);
  const temp=new THREE.Object3D();
  let shadowTexture;
  function contact(root,width,length){
    if(!shadowTexture){
      const n=48,data=new Uint8Array(n*n*4);
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        const r=Math.max(0,1-((i+.5)/n*2-1)**4-((j+.5)/n*2-1)**4);
        data.set([23,29,30,Math.round(81*r*r)],4*(j*n+i));
      }
      shadowTexture=new THREE.DataTexture(data,n,n);shadowTexture.magFilter=THREE.LinearFilter;shadowTexture.needsUpdate=true;
    }
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(length,width),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1}));
    mesh.rotation.x=-Math.PI/2;mesh.position.y=.030;mesh.renderOrder=1;root.add(mesh);
  }
  function components(parent,finish){
    const batches=new Map();
    function place(g,m,x,y,z,w,h,d,rx=0,ry=0,rz=0){
      const id=g.uuid+m.uuid;
      if(!batches.has(id))batches.set(id,{g,m,matrices:[]});
      temp.position.set(x,y,z);temp.rotation.set(rx,ry,rz,'YXZ');temp.scale.set(w,h,d);temp.updateMatrix();
      batches.get(id).matrices.push(temp.matrix.clone());
    }
    function box(x,y,z,w,h,d,m,rx=0,ry=0,rz=0){place(block,m,x,y,z,w,h,d,rx,ry,rz)}
    function finishParts(){
      for(const {g,m,matrices} of batches.values()){
        const mesh=new THREE.InstancedMesh(g,m,matrices.length);
        matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.receiveShadow=true;parent.add(mesh);
      }
      batches.clear();
    }
    return {T:THREE,box,place,finish,finishParts};
  }
  function makeVehicle(parent,finish,name,length,width){
    const root=new THREE.Group();root.name=name;parent.add(root);
    const parts=components(root,finish),axles=[];
    function wheel(dx,r,track){
      for(const side of [-1,1]){
        const z=side*track,hub=z+side*.14;
        parts.place(tyreShape,finish('#343b3c'),dx,r,z,r,.24,r,Math.PI/2);
        parts.place(tyreShape,finish('#9a9c95',.44),dx,r,hub,.50*r,.052,.50*r,Math.PI/2);
        axles.push([dx,r,hub+side*.033]);
      }
    }
    let marks;
    function complete(){
      parts.finishParts();
      marks=new THREE.InstancedMesh(block,finish('#59635e',.32),axles.length);
      marks.frustumCulled=false;root.add(marks);contact(root,width,length);roll(0);
    }
    function roll(distance){
      for(const [i,[x,r,z]] of axles.entries()){
        const angle=-distance/r+.33;
        temp.position.set(x+Math.cos(angle)*r*.19,r+Math.sin(angle)*r*.19,z);
        temp.rotation.set(0,0,angle);temp.scale.set(r*.33,r*.14,.027);temp.updateMatrix();marks.setMatrixAt(i,temp.matrix);
      }
      marks.instanceMatrix.needsUpdate=true;
    }
    return {root,parts:{...parts,wheel},complete,roll};
  }
  const sphere=new THREE.SphereGeometry(1,9,7);
  function commuter(parent,finish,id){
    const root=new THREE.Group();root.name='通勤乘客 '+(id+1);parent.add(root);
    const body=new THREE.Group();root.add(body);
    const jacket=finish(['#6c8590','#b28968','#70856e','#8e7372'][id]),trousers=finish('#43505a');
    function piece(parent,g,m,x,y,z,w,h,d){const n=new THREE.Mesh(g,m);n.position.set(x,y,z);n.scale.set(w,h,d);parent.add(n);return n}
    piece(body,sphere,jacket,0,1.14,0,.22,.32,.155);
    piece(body,sphere,finish('#b3937f'),0,1.59,.006,.126,.156,.12);
    piece(body,sphere,finish('#4f4944'),0,1.65,-.018,.131,.119,.119);
    const legs=[],arms=[];
    for(const s of [-1,1]){
      const hip=new THREE.Group();body.add(hip);hip.position.set(s*.093,.87,0);legs.push(hip);
      piece(hip,block,trousers,0,-.397,0,.125,.79,.15);piece(hip,block,finish('#455051'),0,-.78,.032,.14,.12,.23);
      const arm=new THREE.Group();body.add(arm);arm.position.set(s*.23,1.36,.015);arms.push(arm);
      piece(arm,block,jacket,0,-.239,0,.101,.48,.135);piece(arm,sphere,finish('#b3937f'),0,-.505,.015,.052,.077,.056);
    }
    root.scale.setScalar([1,.95,1.035,.98][id]);contact(root,.45,.52);
    return {root,walk(x,y,z,heading,phase,stride,near){
      root.visible=true;root.position.set(x,y,z);root.rotation.y=heading;
      if(near){
        const swing=Math.sin(phase)*stride;
        legs[0].rotation.x=swing*.42;legs[1].rotation.x=-swing*.42;
        arms[0].rotation.x=-swing*.30;arms[1].rotation.x=swing*.30;
        body.position.y=.022*stride*Math.abs(Math.cos(phase));
      }
    }};
  }

  return {components,makeVehicle,commuter};
}

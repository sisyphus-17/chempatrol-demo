import {journey,curve,mod,smooth} from './routes.js';

export function yardForklift(parent,api){
  const {T:THREE,finish,actors:{components}}=api;
  const root=new THREE.Group();root.name='装卸叉车';parent.add(root);
  const frame=components(root,finish),steel=finish('#59645f',.38),yellow=finish('#b19862');
  const tyre=finish('#404843'),rim=finish('#a4a89c',.36),cyl=new THREE.CylinderGeometry(1,1,1,14);
  const {box}=frame;
  box(0,.65,0,1.27,.89,2.02,yellow);box(0,.75,-.79,1.28,.72,.46,yellow);
  box(0,1.13,-.14,.58,.17,.55,steel);box(0,1.38,-.38,.61,.54,.13,steel);
  for(const s of [-1,1]){
    box(s*.49,1.67,-.48,.085,1.40,.085,steel);box(s*.49,1.67,.48,.085,1.40,.085,steel);
    box(s*.48,1.40,1.08,.105,2.35,.14,steel);
    for(const dz of [-.65,.66]){
      frame.place(cyl,tyre,s*.608,.316,dz,.316,.20,.316,0,0,Math.PI/2);
      frame.place(cyl,rim,s*.718,.316,dz,.145,.035,.145,0,0,Math.PI/2);
    }
  }
  box(0,2.38,0,1.34,.13,1.4,steel);box(0,1.32,.11,.39,.56,.27,finish('#69838c'));
  const head=new THREE.SphereGeometry(1,9,8);
  frame.place(head,finish('#a88e78'),0,1.78,.11,.137,.166,.13);
  frame.place(head,finish('#bfae77'),0,1.86,.11,.146,.105,.14);
  frame.finishParts();
  const lift=new THREE.Group();lift.name='货叉升降架';root.add(lift);
  const fork=components(lift,finish);fork.box(0,.62,1.14,.97,.79,.10,steel);
  for(const s of [-1,1]){
    fork.box(s*.30,.127,1.65,.105,.075,1.16,steel);
    fork.box(s*.32,.49,1.15,.10,.77,.12,steel);
  }
  fork.finishParts();
  const load=new THREE.Group();load.name='周转托盘';parent.add(load);
  const cargo=components(load,finish),wood=finish('#988566'),crate=finish('#b0a58b');
  for(const dx of [-.68,0,.68])cargo.box(dx,.083,0,.15,.16,1.15,wood);
  cargo.box(0,.202,0,1.58,.095,1.17,wood);cargo.box(0,.77,0,1.44,1.05,1.01,crate);
  for(const dx of [-.40,.40])cargo.box(dx,1.307,0,.042,.028,1.03,steel);
  cargo.finishParts();
  const A={x:143,z:-340.9},B={x:134,z:-340.6},reach=1.65;
  const stop=n=>({x:n.x,z:n.z+reach,yaw:Math.PI/2});
  const legs=[];
  function wait(name,pose,duration){legs.push({name,pose,duration})}
  function travel(name,pts,speed,gear=1){legs.push({name,path:curve(THREE,pts),speed,gear})}
  function transfer(a,b,s,tag){
    const za=a.z+reach,zb=b.z+reach;
    wait('pick'+tag,stop(a),2.7);
    travel('back'+tag,[[a.x,za],[a.x,za+1.4],[a.x+s*1.25,za+3.8],[a.x+s*3.9,za+5.0],[a.x+s*5.05,za+5.0]],1.10,-1);
    travel('carry'+tag,[[a.x+s*5.05,za+5.0],[a.x+s*3.4,za+5.0],[b.x+s*3.0,zb+5.05],[b.x+s*.72,zb+3.60],[b.x,zb+1.38],[b.x,zb]],1.62);
    wait('drop'+tag,stop(b),2.65);
    travel('clear'+tag,[[b.x,zb],[b.x,zb+3.35]],.96,-1);
    wait('await'+tag,{x:b.x,z:zb+3.35,yaw:Math.PI/2},2.8);
    travel('insert'+tag,[[b.x,zb+3.35],[b.x,zb]],.87);
  }
  transfer(A,B,1,'A');transfer(B,A,-1,'B');
  const route=journey(legs),ground=-.252;
  return function update(time){
    const pose=route.at(time),tag=pose.leg.slice(-1),target=tag==='A'?B:A;
    const part=pose.leg.slice(0,-1);
    const height=part==='pick'?.43*smooth((pose.elapsed-.35)/1.50):
      part==='drop'?.43*(1-smooth((pose.elapsed-.20)/1.64)):['back','carry'].includes(part)?.43:0;
    root.position.set(pose.x,ground,pose.z);root.rotation.y=pose.yaw+Math.PI/2;lift.position.y=height;
    if(['pick','back','carry','drop'].includes(part)){
      const yaw=root.rotation.y;load.position.set(pose.x+Math.sin(yaw)*reach,ground+height,pose.z+Math.cos(yaw)*reach);load.rotation.y=yaw;
    }else{load.position.set(target.x,ground,target.z);load.rotation.y=Math.PI}
    return {phase:pose.leg,height};
  };
}

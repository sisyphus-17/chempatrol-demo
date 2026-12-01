import {freightVehicle,shuttleBody} from './frontage.js';
import {frontageRoute,freightRoute,roadHeight,curve,smooth,clamp,mod} from './routes.js';
import {yardForklift} from './forklift.js';

function makeDoors(parent,api){
  const {T:THREE,finish,actors:{components}}=api;
  const leaves=[];
  for(const x of [-1.15,3.87])for(const side of [-1,1]){
    const node=new THREE.Group(),ax=x+side*.285;node.position.set(ax,0,1.243);parent.add(node);
    node.name=x>0?'前门扇':'后门扇';const part=components(node,finish);
    part.box(0,1.57,0,.563,2.28,.055,finish('#596c68'));
    part.box(0,1.77,.034,.444,1.62,.025,finish('#465e61',.25));
    part.box(0,.72,.035,.451,.33,.029,finish('#c8cab7'));
    part.finishParts();leaves.push({node,ax,side});
  }
  return fraction=>{for(const {node,ax,side} of leaves)node.position.x=ax+side*.58*fraction};
}
function passengers(api,group,front){
  const {commuter}=api.actors;
  const {stopX,stopZ}=front,rear=stopX+1.15,nose=stopX-3.87;
  return Array.from({length:4},(_,id)=>{
    const person=commuter(group,api.finish,id),pair=id%2;
    const wait=[nose+pair*1.28-.34,stopZ-4.23-pair*.27];
    const walkOut=curve(api.T,[[rear,stopZ-.70],[rear,stopZ-1.68],[rear+.35,stopZ-3.15],[rear+3.2,stopZ-4.48],
      [-68,191.1+pair*.26],[-63,189.62+pair*.26],[-51,188.23+pair*.26],[-36,188.24+pair*.26],[-25,189.8+pair*.26],[-20.8+pair,189.16]]);
    const walkBack=curve(api.T,[[-20.8+pair,189.16],[-25,189.48],[-36,187.99],[-51,188.0],[-63,189.36],[-68,190.83],[-73,192.31],wait]);
    const board=curve(api.T,[wait,[nose+pair*.38,stopZ-3.44],[nose,stopZ-2.26],[nose,stopZ-1.38],[nose,stopZ-.55]]);
    function feet(z){
      const k=stopZ-z;if(k>2.63)return -.107;
      return -.192+.75*(1-smooth((k-.62)/1.25));
    }
    function follow(path,dist,walking,near){
      const pose=path.at(dist);
      person.walk(pose.x,feet(pose.z),pose.z,pose.yaw+Math.PI/2,dist*5.67+id,walking,near);
    }
    return function update(t,camera){
      const relative=front.busTime(t),period=front.bus.seconds,q=mod(relative,period);
      const exits=mod(Math.floor(relative/period)+Math.floor(id/2),2)===0;
      const near=camera.position.distanceToSquared(person.root.position)<155**2;
      if(exits){
        const start=1.63+pair*1.31,speed=1.26+pair*.04;
        const returnAt=period-walkBack.length/speed-5.2-pair*.75;
        if(q<start){person.root.visible=false;return}
        if(q<returnAt){
          const d=Math.min(walkOut.length,(q-start)*speed);
          follow(walkOut,d,d<walkOut.length?1:0,near);
        }else{
          const d=Math.min(walkBack.length,(q-returnAt)*speed);
          follow(walkBack,d,d<walkBack.length?1:0,near);
        }
      }else{
        const start=4.35+pair*2.21,walk=(q-start)*1.06;
        if(walk>=board.length){person.root.visible=false;return}
        follow(board,Math.max(0,walk),walk>0?1:0,near);
      }
    };
  });
}
export function districtMotion(api){
  const {T:THREE,actors:{makeVehicle}}=api;
  const root=new THREE.Group();root.name='园区交通与装卸';root.userData.buildPhase="parkTraffic";api.outside.add(root);
  const finish=api.finish,front=frontageRoute(api);
  const bus=makeVehicle(root,finish,'通勤班车',11.0,3.12);
  shuttleBody(bus.parts,0,0,0,0);bus.complete();
  const busDoors=makeDoors(bus.root,api),walkers=passengers(api,root,front);
  const van=makeVehicle(root,finish,'园区配送车',7.50,2.82);
  freightVehicle(van.parts,0,0,0,0,7.35,'#cbc8b5','#a9b2aa');van.complete();
  function apply(vehicle,pose,camera,y){
    vehicle.root.position.set(pose.x,y,pose.z);vehicle.root.rotation.y=pose.yaw;
    if(camera.position.distanceToSquared(vehicle.root.position)<175**2)vehicle.roll(pose.roll);
  }
  const operations=[];
  for(const west of [true,false]){
    const service=freightRoute(api,west),vehicles=[];
    for(let i=0;i<2;i++){
      const unit=makeVehicle(root,finish,(west?'西库':'东库')+'货车 '+(i+1),service.length,2.92);
      freightVehicle(unit.parts,0,0,0,0,service.length,['#a4b5aa','#ac9d83','#a3aba3','#839990'][(west?0:2)+i],i?'#b6b6a9':'#a0aaa4');unit.complete();vehicles.push(unit);
    }
    operations.push((t,camera)=>{
      let open=0;
      vehicles.forEach((unit,i)=>{
        const time=t+(i?service.outerStop-3.2:0)+(west?12:1.55),pose=service.route.at(time);
        apply(unit,pose,camera,roadHeight(pose.x,pose.z));
        if(pose.leg==='central')open=Math.max(open,smooth((pose.elapsed-.8)/2)*smooth((pose.duration-pose.elapsed-.45)/1.8));
      });
      const shutter=api.shutters.get(west?71:116);
      if(shutter)shutter.scale.y=1-open*.95;
    });
  }
  const forklift=yardForklift(root,api);
  return {root,update(time,camera){
    const p=front.bus.at(front.busTime(time));
    apply(bus,p,camera,roadHeight(p.x,p.z));
    const open=p.leg==='boarding'?smooth((p.elapsed-.28)/1.02)*smooth((p.duration-p.elapsed-.39)/1.30):0;
    busDoors(open);
    const d=front.vanDistance(time),v=front.plain.at(d);v.roll=d;
    apply(van,v,camera,roadHeight(v.x,v.z));
    walkers.forEach(w=>w(time,camera));operations.forEach(o=>o(time,camera));forklift(time);
  }};
}

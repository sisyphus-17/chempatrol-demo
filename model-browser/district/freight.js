import {labelPlate} from './frontage.js';
import {roadCoordinate} from './land.js';

function roofFinish(api,base) {
  const {T}=api,w=512,h=128,nPanels=8;
  const pixels=new Uint8Array(w*h*4),normals=new Uint8Array(w*h*4);
  for(let z=0;z<h;z++)for(let x=0;x<w;x++){
    const panel=Math.floor(x/(w/nPanels)),u=x/(w/nPanels)-panel;
    const d=Math.min(u,1-u),dist=Math.max(0,1-d/.067);
    const weather=Math.sin(2*Math.PI*z/h+panel*.89)*.90+Math.sin((panel+1)*2.34)*2.0+
      .6*Math.sin(z*14*Math.PI/h+panel)*Math.cos(x*.55)+.3*Math.sin(x*.49+z*.9);
    const folded=(u<.5?1:-1)*dist,mark=weather+dist*3.0;
    const i=4*(z*w+x);
    pixels.set([Math.round(base[0]+mark),Math.round(base[1]+mark),Math.round(base[2]+mark),255],i);
    normals.set([Math.round(128+folded*78),Math.round(128+Math.sin(u*Math.PI*2)*2.0),Math.round(255-29*dist),255],i);
  }
  const makeMap=(data,colour)=>{
    const tex=new T.DataTexture(data,w,h);tex.wrapS=tex.wrapT=1000;tex.minFilter=1008;tex.magFilter=1006;
    tex.generateMipmaps=true;tex.anisotropy=Math.min(8,api.renderer.capabilities.getMaxAnisotropy());
    if(colour)tex.colorSpace='srgb';tex.needsUpdate=true;return tex;
  };
  const mat=new T.MeshStandardMaterial({map:makeMap(pixels,true),normalMap:makeMap(normals,false),roughness:.55,metalness:.23});
  mat.normalScale.set(.62,.48);return mat;
}

// World-scaled sheet UVs keep the folds equally wide across halls of different sizes.
function slopedSheet(api,xmin,xmax,cz,half,eave,rise,sign,mat) {
  const {T,object}=api,z0=cz+sign*half,z1=cz;
  const v=[xmin,eave,z0,xmax,eave,z0,xmin,eave+rise,z1,xmax,eave+rise,z1];
  const uv=[xmin/7.6,z0/8,xmax/7.6,z0/8,xmin/7.6,z1/8,xmax/7.6,z1/8];
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(new Float32Array(v),3));
  g.setAttribute('uv',new T.BufferAttribute(new Float32Array(uv),2));
  g.setIndex(sign>0?[0,1,2,2,1,3]:[0,2,1,2,3,1]);g.computeVertexNormals();
  const mesh=object(g,mat);mesh.name='Folded steel roof sheets';mesh.castShadow=true;
}

export function addFactoryRoofs(api) {
  const {root,box,pole,finish}=api;
  const names=['Maintenance_workshop','Finished_product_warehouse','Electrical_substation','Rosin_handling_building'];
  const roofs=names.map(name=>root.getObjectByName(name+'__Roof')).filter(Boolean);
  // Native roof assemblies already contain their flashing, drainage and fasteners.
  const legacy=roofs.filter(roof=>!roof.userData.integratedRoofFittings);
  let downpipes=(roofs.length-legacy.length)*4;
  if(!legacy.length)return {roofs:roofs.length,downpipes};
  const sheet=roofFinish(api,[44,79,114]),flashing=finish('#536f87',.40),gutter=finish('#586b74',.5);
  const leads=finish('#768483',.40);
  for(const original of legacy){
    const name=original.name.replace(/__Roof$/,'');
    let envelope=original.userData.physicsBox;
    if(!envelope)original.traverse(mesh=>{
      if(!mesh.userData.physicsBox)return;
      if(!envelope)envelope=mesh.userData.physicsBox.clone();
      else envelope.union(mesh.userData.physicsBox);
    });
    if(!envelope||envelope.isEmpty())continue;
    const {min,max}=envelope,midX=(min.x+max.x)*.5,midZ=(min.z+max.z)*.5;
    const skin=api.zone('roof',name+' roof fittings',()=>{
      const width=max.x-min.x,half=(max.z-min.z)*.5,rise=Math.min(.36,half*.0175),eave=max.y+.099;
      for(const sign of [-1,1]){
        slopedSheet(api,min.x,max.x,midZ,half,eave,rise,sign,sheet);
        const outer=midZ+sign*(half+.07);
        box(midX,eave-.045,outer,width+.11,.15,.15,flashing);
        box(midX,eave-.132,outer+sign*.11,width+.08,.17,.24,gutter);
        // A shoe at each corner connects the gutter to a vertical pipe against the facade.
        for(const x of [min.x+.65,max.x-.65]){
          const wallZ=midZ+sign*(half-.14);
          pole(x,(eave-.53)/2+.09,wallZ,.085,eave-.71,leads);
          box(x,eave-.36,(outer+wallZ)/2,.17,.16,Math.abs(outer-wallZ)+.23,leads);
          box(x,.29,wallZ+sign*.10,.17,.19,.38,leads);
          downpipes++;
        }
      }
      box(midX,eave+rise+.035,midZ,width+.08,.09,.40,flashing);
    });
    api.roofs.set(original,skin);
  }
  return {roofs:roofs.length,downpipes};
}

function dockShelter(api,dx,face,number){
  const {box,finish}=api;
  const off=finish('#818982',.24),black=finish('#424a47'),steel=finish('#9ba39b',.49);
  box(dx,2.78,face+.18,4.55,3.64,.34,black);
  if(dx===71||dx===116){
    const shutter=new api.T.Group();shutter.name='装卸卷门 '+number;shutter.position.set(dx,4.55,face+.365);
    const panel=api.actors.components(shutter,api.finish);
    panel.box(0,2.91-4.55,0,3.73,3.23,.095,off);
    for(let y=1.56;y<4.45;y+=.30)panel.box(0,y-4.55,.063,3.69,.029,.025,steel);
    panel.finishParts();shutter.userData.buildPhase="parkBuildings";api.outside.add(shutter);api.shutters.set(dx,shutter);
  }else{
    box(dx,2.91,face+.365,3.73,3.23,.095,off);
    for(let y=1.56;y<4.45;y+=.30)box(dx,y,face+.428,3.69,.029,.025,steel);
  }
  for(const d of [-1.99,1.99]){
    box(dx+d,2.77,face+.46,.24,3.48,.24,black);
    box(dx+d,1.10,face+.79,.31,.58,.35,black);
  }
  box(dx,4.54,face+.45,4.2,.29,.25,black);
  box(dx,1.10,face+.70,3.42,.15,.95,steel);
  labelPlate(api,number,1.24,.73,dx,5.11,face+.17,'#717f79','#ebe8d7');
}

export function addOffsiteFreight(api) {
  const {T,finish,box,pole,pavingLoop,object,apron,ribbon,roadLine}=api;
  const y=-.28,wall=finish('#adb0a3',.22),siding=finish('#99a295',.31);
  const plinth=finish('#989689'),zinc=finish('#8c9892',.43),dark=finish('#64716d',.36),glass=finish('#647f82',.31);
  const paint=finish('#c2bda5'),drain=finish('#606864',.45);
  const concrete=finish('#9b9e93'),pad=finish('#80837b'),timber=finish('#9a896b');
  const cx=91,cz=-356,half=10,halfX=40,face=cz+half;
  pavingLoop([[36,-373],[173,-373],[175,-365],[175,-312],[170,-308.9],[37,-309.5],[31,-316],[31,-363]],y,apron);
  // Short entry aprons meet the surveyed alignment of the service street.
  for(const x of [57,105,157]){
    const end=roadCoordinate(api.back,x,'x').z-3.65;
    pavingLoop([[x-4.85,-312],[x+4.85,-312],[x+4.85,end-2.3],[x+6.70,end],[x-6.70,end],[x-4.85,end-2.3]],-.195,pad);
  }
  box(cx,y+.51,cz,2*halfX+1.0,1.03,2*half+1.0,plinth);
  box(cx,y+3.86,cz,2*halfX,6.50,2*half,wall);
  for(const sign of [-1,1]){
    for(let x=cx-halfX+1;x<cx+halfX;x+=1.75)box(x,y+3.72,cz+sign*(half+.05),.105,5.82,.11,siding);
    box(cx,y+6.84,cz+sign*(half+.12),halfX*2+.39,.20,.24,zinc);
  }
  const sheet=roofFinish(api,[137,146,138]);
  for(const sign of [-1,1])slopedSheet(api,cx-halfX-.42,cx+halfX+.42,cz,half+.65,6.84,1.26,sign,sheet);
  for(const side of [-1,1]){
    const x=cx+side*halfX;
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(new Float32Array([x,6.82,cz-half-.10,x,8.10,cz,x,6.82,cz+half+.10]),3));
    g.setIndex(side===1?[0,1,2]:[0,2,1]);g.computeVertexNormals();object(g,wall);
  }
  // Three northlight monitors and a row of windows break up the long metal roof.
  for(const dx of [-24,0,24]){
    box(cx+dx,8.14,cz,16.0,1.0,2.86,siding);
    box(cx+dx,8.26,cz+1.45,15.7,.67,.055,glass);
    for(let i=-7.62;i<8;i+=1.63)box(cx+dx+i,8.25,cz+1.49,.08,.70,.11,dark);
    box(cx+dx,8.76,cz,16.55,.20,3.27,zinc,-.10);
  }
  for(const x of [56,71,86,101,116])dockShelter(api,x,face,String(1+[56,71,86,101,116].indexOf(x)).padStart(2,'0'));
  for(const x of [51,81,111,125]){
    box(x,5.15,face+1.12,.11,.10,2.36,zinc,-.16);
    box(x,4.91,face+1.24,.10,.10,2.15,dark,-.33);
  }
  box(88.5,5.46,face+1.21,79,.19,2.85,zinc,-.09);
  box(88.5,5.27,face+2.64,79,.25,.16,dark);
  for(const x of [56,71,86,101,116]){
    for(const side of [-1,1])box(x+side*2.22,y+.025,face+10.88,.115,.018,19.5,paint);
    box(x,y+.038,face+20.59,4.53,.018,.12,paint);
  }
  for(let x=40;x<=168;x+=4.4)box(x,y+.021,-312.4,2.15,.014,.12,paint);
  for(const x of [58,87,118,149])box(x,y+.043,-316.7,2.0,.018,.19,drain);
  // Storage is confined to its own hardstand with a clear service aisle to the docks.
  box(150,y+.021,-349.6,26.5,.032,30.5,concrete);
  const colours=['#72827e','#9c8070','#91988a'];
  function container(x,z,colour){
    const mat=finish(colour,.23),angle=finish('#888b7f',.4),w=2.43,len=6.05,h=2.59;
    box(x,y+h*.5+.04,z,w,h,len,mat);
    for(const s of [-1,1]){
      for(let k=-len/2+.17;k<len/2;k+=.35)box(x+s*(w/2+.018),y+h*.52,z+k,.055,h*.86,.052,angle);
      box(x,y+h+.04,z+s*(len/2-.05),w+.045,.11,.12,angle);
      box(x+s*w*.25,y+h*.52,z+len/2+.028,.057,h*.90,.05,angle);
    }
  }
  [[144,-356,0],[147,-356,2],[151,-356,1],[150,-345,2],[154,-345,0]].forEach(([x,z,c])=>container(x,z,colours[c]));
  for(const [x,z] of [[147,-339],[155,-356]]){
    box(x,y+.10,z,1.68,.20,1.24,timber);box(x,y+.88,z,1.49,1.38,1.09,finish('#a49d86'));
    for(const dx of [-.41,.41])box(x+dx,y+1.58,z,.051,.041,1.14,dark);
  }
  for(const [x,z] of [[39,-337],[135,-329],[166,-364]]){
    box(x,y+.18,z,.49,.36,.49,plinth);pole(x,y+3.45,z,.092,6.9,dark);
    box(x,y+6.89,z+.42,.31,.16,1.23,zinc,-.067);
  }
  return {docks:5,containerCount:5,freightVehicles:4,front:face,yard:[31,-373,175,-309]};
}

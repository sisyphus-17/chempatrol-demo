import {roadCoordinate} from './land.js';

export function labelPlate(api,text,width,height,x,y,z,background,ink,angle=0) {
  const {T,object}=api,canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=Math.max(40,Math.round(512*height/width));
  const ctx=canvas.getContext('2d');ctx.fillStyle=background;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle=ink;ctx.textBaseline='middle';ctx.textAlign='center';
  ctx.font='600 '+Math.floor(canvas.height*.59)+'px "Microsoft YaHei", sans-serif';
  ctx.fillText(text,canvas.width/2,canvas.height*.52,canvas.width*.91);
  const tex=new T.DataTexture(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
  tex.colorSpace='srgb';tex.flipY=true;tex.minFilter=1008;tex.magFilter=1006;tex.generateMipmaps=true;tex.anisotropy=4;tex.needsUpdate=true;
  const mesh=object(new T.PlaneGeometry(width,height),new T.MeshStandardMaterial({map:tex,roughness:.8}));
  mesh.position.set(x,y,z);mesh.rotation.y=angle;return mesh;
}

function vehicleFrame(api,x,y,z,angle) {
  const {box,place}=api,c=Math.cos(angle),s=Math.sin(angle);
  function location(dx,dy,dz){return [x+dx*c+dz*s,y+dy,z-dx*s+dz*c]}
  function panel(dx,dy,dz,w,h,d,material,tilt=0) {
    box(...location(dx,dy,dz),w,h,d,material,0,angle,tilt);
  }
  const tyre=api.finish('#343b3c'),hub=api.finish('#9a9c95',.44);
  function wheel(dx,r,track){
    if(api.wheel){api.wheel(dx,r,track);return}
    for(const side of [-1,1]){
      place(wheelGeometry(api),tyre,...location(dx,r,side*track),r,.23,r,Math.PI/2,angle);
      place(wheelGeometry(api),hub,...location(dx,r,side*(track+.128)),r*.49,.055,r*.49,Math.PI/2,angle);
    }
  }
  return {panel,location,wheel};
}
function wheelGeometry(api){return api.wheelGeometry??=(new api.T.CylinderGeometry(1,1,1,18))}
export function freightVehicle(api,x,z,angle,base,length=12,cabHex='#b8c2b4',bodyHex='#a0abaa') {
  const {finish}=api,{panel,wheel}=vehicleFrame(api,x,base,z,angle);
  const metal=finish('#626965',.40),boxwork=finish(bodyHex,.22),cab=finish(cabHex,.22),windows=finish('#465a61',.20);
  const moulding=finish('#c2c7bc',.43),red=finish('#9c6156'),light=finish('#d4cdb4');
  const rear=-length/2,front=length/2,boxFront=front-2.65,boxLength=boxFront-rear;
  panel(0,.95,0,length-.25,.28,1.69,metal);
  panel((rear+boxFront)/2,2.37,0,boxLength,2.43,2.38,boxwork);
  for(const sign of [-1,1]){
    panel((rear+boxFront)/2,1.22,sign*1.186,boxLength,.13,.05,moulding);
    panel((rear+boxFront)/2,3.61,sign*1.186,boxLength,.08,.05,moulding);
    for(let dx=rear+.14;dx<boxFront;dx+=.85)panel(dx,2.38,sign*1.203,.047,2.20,.032,moulding);
    panel(front-1.03,2.35,sign*1.11,1.12,.64,.04,windows);
    panel(front-.38,2.52,sign*1.29,.15,.24,.16,metal);
    panel(rear+.06,1.13,sign*.86,.10,.16,.31,red);
  }
  panel(front-1.16,1.83,0,2.16,1.85,2.21,cab);
  panel(front-1.16,2.80,0,2.01,.18,2.22,cab);
  panel(front-.066,2.34,0,.06,.65,1.97,windows);panel(front-.038,1.35,0,.08,.29,1.35,metal);
  for(const sign of [-1,1])panel(front-.033,1.5,sign*.85,.085,.17,.32,light);
  wheel(front-1.11,.46,1.04);wheel(rear+1.86,.49,1.09);
  if(length>10)wheel(rear+3.03,.49,1.09);
}

export function shuttleBody(api,x,z,angle,base) {
  const {finish}=api,{panel,wheel}=vehicleFrame(api,x,base,z,angle);
  const body=finish('#d4d1bc',.18),belt=finish('#647e77',.25),tyre=finish('#343e40');
  const glass=finish('#40575d',.31),pillar=finish('#586967',.39),trim=finish('#a4aea6',.40),light=finish('#d9cfb2');
  const length=10.7,half=length/2;
  panel(0,.59,0,length-.20,.25,2.26,tyre);
  panel(0,.77,0,length-.25,.13,2.27,body);
  for(const end of [-1,1])panel(end*(half-.12),1.55,0,.17,1.84,2.25,body);
  panel(-.08,2.97,0,length-.29,.14,2.35,body);panel(-.85,3.14,0,2.2,.26,1.36,trim);
  for(const side of [-1,1]){
    const spans=side<0?[[-half+.08,half-.12]]:[[-half+.08,-1.77],[-.53,3.25],[4.49,half-.12]];
    for(const [a,b] of spans){
      const dx=(a+b)/2,w=b-a;
      panel(dx,1.33,side*1.15,w,1.07,.085,body);panel(dx,1.30,side*1.197,w,.37,.034,belt);
      panel(dx,2.35,side*1.16,w,.94,.065,glass);panel(dx,1.85,side*1.197,w,.075,.050,trim);
      for(let m=a+1.17;m<b-.13;m+=1.31)panel(m,2.35,side*1.205,.065,.95,.032,pillar);
    }
    panel(half-.55,2.53,side*1.28,.36,.095,.18,tyre);
    panel(half-.39,2.43,side*1.36,.17,.23,.20,tyre);
  }
  for(const dx of [-1.15,3.87]){
    panel(dx,.46,.97,1.22,.15,.49,tyre);
    panel(dx,.33,1.10,1.20,.11,.26,trim);
    panel(dx,2.86,1.171,1.23,.17,.12,pillar);
  }
  for(const dx of [-3.75,-2.48,.37,1.55,2.56])for(const dz of [-.63,.61]){
    panel(dx,1.01,dz,.65,.20,.41,belt);panel(dx-.24,1.30,dz,.15,.57,.42,belt);
  }
  panel(half-.023,2.39,0,.11,.86,2.16,glass);panel(half-.005,2.89,0,.10,.19,1.71,tyre);
  panel(-half+.025,2.37,0,.08,.76,1.89,glass);
  for(const side of [-1,1]){
    panel(half+.028,1.39,side*.87,.045,.19,.39,light);
    panel(-half-.012,1.40,side*.95,.043,.33,.12,api.finish('#a25c52'));
  }
  wheel(-3.10,.50,1.105);wheel(3.10,.50,1.105);
}

export function addFrontage(api) {
  const {T,frontage,finish,box,pole,place,object}=api;
  const border=finish('#ada999'),paver=finish('#9d9a89'),asphalt=finish('#525654'),paint=finish('#cfc9ae');
  const samples=[];
  function entry(x){return roadCoordinate(frontage,x,'x').z}
  for(let x=-128;x<=-32;x+=1){
    const inT=Math.max(0,Math.min(1,(x+126)/19)),outT=Math.max(0,Math.min(1,(-34-x)/16));
    const t=Math.min(inT,outT),smooth=t*t*(3-2*t);
    samples.push({x,z:entry(x),offset:6.55+3.66*smooth});
  }
  function strip(name,mat,y,near,far){
    const v=[],ix=[],uv=[];for(const [i,row] of samples.entries()){
      const {x,z}=row;
      for(const offset of [near(row),far(row)]){
        v.push(x,y,z-offset);uv.push(x*.2,(z-offset)*.2);
      }
      if(i){const a=(i-1)*2;ix.push(a,a+2,a+1,a+1,a+2,a+3)}
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(new Float32Array(v),3));
    g.setAttribute('uv',new T.BufferAttribute(new Float32Array(uv),2));g.setIndex(ix);g.computeVertexNormals();
    const mesh=object(g,mat);mesh.name=name;
  }
  strip('Recessed shuttle bay',asphalt,-.213,()=>5.53,r=>r.offset);
  strip('Accessible boarding walk',paver,-.125,r=>r.offset+.16,r=>r.offset+3.60);
  strip('Boarding kerb',border,-.113,r=>r.offset-.09,r=>r.offset+.23);
  strip('Road edge through bus stop',paint,-.177,r=>r.offset-.40,r=>r.offset-.25);
  for(let x=-111;x< -48;x+=4.2)box(x,-.184,entry(x)-5.97,2.0,.022,.16,paint);
  const x=-78,z=entry(x)-13.30,ground=-.12;
  const posts=finish('#788581',.52),edge=finish('#788883',.44),back=finish('#657873',.34),seat=finish('#91876c');
  const glazing=new T.MeshStandardMaterial({color:'#acc8bd',metalness:.08,roughness:.26,transparent:true,opacity:.37,depthWrite:false});
  // The open side and the boarding doors both face the continuous walkway.
  box(x,ground-.012,z-1.2,15.6,.18,3.23,paver);
  box(x,ground+2.99,z-.03,14.85,.22,2.65,edge,-.056);box(x,ground+2.83,z+1.30,14.86,.20,.13,back);
  for(const dx of [-6.95,-3.35,.27,3.88,7.00]){
    box(x+dx,ground+1.38,z-.98,.13,2.78,.13,posts);
    box(x+dx,ground+2.66,z+.07,.11,.09,2.18,posts,-.055);
  }
  for(const dx of [-5.12,-1.55,2.08,5.47])box(x+dx,ground+1.40,z-.99,3.27,1.96,.040,glazing);
  for(const dx of [-4.45,2.10]){
    box(x+dx,ground+.51,z-.32,3.75,.16,.55,seat);box(x+dx,ground+.84,z-.64,3.75,.46,.10,seat,-.10);
    for(const d of [-1.29,1.29])box(x+dx+d,ground+.25,z-.32,.13,.51,.41,posts);
  }
  const sx=x+8.3;box(sx,ground+1.55,z+.30,.13,3.13,.15,posts);
  box(sx,ground+2.72,z+.36,1.55,.76,.17,back);labelPlate(api,'园区通勤',1.48,.66,sx,ground+2.72,z+.457,'#52665f','#e8e6d4');
  const bx=-78.6,bz=entry(bx)-8.19;
  return {bus:[bx,bz],stop:[x,z],bayOffsets:[6.55,10.21]};
}

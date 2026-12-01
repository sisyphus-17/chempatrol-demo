import {roadCoordinate} from './land.js';

export function finishLandscape(api,channel) {
  const {T,box,pole,place,object,pavingLoop,roadLine,ribbon,finish,canopy}=api;
  let seed=24310;
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  function smooth(t){return t*t*(3-2*t)}
  function hash(x,z){let i=Math.imul(x+83,73856093)^Math.imul(z+99,19349663);i=Math.imul(i^(i>>>16),2246822507);return (i>>>0)/4294967296}
  function tileNoise(x,z,f){
    x=x*f;z=z*f;const ix=Math.floor(x),iz=Math.floor(z),sx=smooth(x-ix),sz=smooth(z-iz);
    const val=(i,j)=>hash((ix+i)%f,(iz+j)%f);
    return (val(0,0)*(1-sx)+val(1,0)*sx)*(1-sz)+(val(0,1)*(1-sx)+val(1,1)*sx)*sz;
  }
  const n=128,leaf=new Uint8Array(n*n*4);
  for(let z=0;z<n;z++)for(let x=0;x<n;x++){
    const u=x/n,v=z/n,t=177+42*tileNoise(u,v,7)+25*tileNoise(u,v,24)+16*tileNoise(u,v,46)+rand()*6;
    leaf.set([Math.round(t*.997),Math.round(t),Math.round(t*.94),255],4*(z*n+x));
  }
  const texture=new T.DataTexture(leaf,n,n);texture.wrapS=texture.wrapT=1000;texture.colorSpace='srgb';
  texture.minFilter=1008;texture.magFilter=1006;texture.generateMipmaps=true;texture.needsUpdate=true;
  const pos=canopy.attributes.position,col=new Float32Array(pos.count*3);
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const l=.64+.27*(y*.5+.5)+.15*Math.pow(Math.sin(x*5+y*3-z*7+.56),2);
    const bump=1+.06*Math.sin(14*x+3*y)*Math.cos(11*z-4*y);
    pos.setXYZ(i,x*bump+.044*y*y,y*(.98+.033*Math.cos(7*z)),z*bump);
    col.set([l,l*(.97+.035*y),l*(.93-.06*y)],i*3);
  }
  pos.needsUpdate=true;canopy.setAttribute('color',new T.BufferAttribute(col,3));canopy.computeVertexNormals();
  const shades=['#495b43','#536445','#596c4c','#4e6348','#647550','#596744'].map(k=>finish(k));
  for(const m of shades){m.map=texture;m.vertexColors=true;m.needsUpdate=true}

  const beds=finish('#6d7156'),path=finish('#9b9887');
  const bedRows=[
    [[-161,184.9],[-147,185.6],[-127,185.5]],
    [[-117,185.2],[-99,185.2],[-85,185.1]],
    [[-76,184.1],[-62,183.9],[-49,183.9],[-30,185.5]],
    [[48,185.1],[62,185.9],[79,186.0],[94,185.5]],
    [[142,186.1],[160,185.8],[177,186.8]]
  ];
  function plantingStrip(controls,width){
    const rows=roadLine(controls);
    ribbon(rows,width,0,-.429,beds);
    for(let i=1;i<rows.length;i+=2){
      const row=rows[i];
      for(let j=0;j<3;j++){
        const x=row.x+(rand()-.5)*2.1,z=row.z+(rand()-.5)*width*.81,s=.44+rand()*.42;
        place(canopy,shades[i%2?1:5],x,-.395+s*.47,z,s*(1.18+rand()*.32),s*.69,s*.94,0,rand()*6);
      }
    }
  }
  for(const points of bedRows)plantingStrip(points,2.15);
  // A set-back pedestrian link leads from the boarding platform to the gate sidewalk.
  const link=roadLine([[-68,191.1],[-63,189.6],[-51,188.2],[-36,188.2],[-25,189.8],[-16.15,188.4]]);
  ribbon(link,1.55,0,-.105,path);
  for(const sign of [-1,1])ribbon(link,.10,sign*.80,-.089,api.curb);
  // A gravel service spur and a landing at the inner bank open onto the inspection track.
  const x=0,{centre,half}=channel(x),bank=centre-half;
  const roadZ=roadCoordinate(api.back,16,'x').z;
  const access=roadLine([[16,roadZ+3.9],[16,roadZ+10],[14,roadZ+15],[8,bank-28],[3,bank-19],[0,bank-7]]);
  ribbon(access,3.25,0,-.416,finish('#93917a'));
  for(const sign of [-1,1])ribbon(access,.48,sign*.72,-.393,finish('#a59d86'));
  pavingLoop([[-3.1,bank-9],[2.9,bank-9],[3.6,bank-7],[4,bank-3.7],[-3.8,bank-3.7]],-.377,finish('#989782'));
  const foundation=finish('#a7a79a'),rail=finish('#848f8b',.5);
  box(0,-.35,bank-2.62,6.25,.25,2.55,foundation);
  for(const dx of [-2.81,0,2.81])pole(dx,.34,bank-1.44,.056,1.25,rail);
  for(const h of [.47,.89])box(0,h,bank-1.44,5.80,.060,.070,rail);
  for(const sign of [-1,1]){
    pole(sign*2.83,.33,bank-3.55,.055,1.21,rail);
    for(const h of [.47,.89])box(sign*2.82,h,bank-2.49,.066,.063,2.13,rail);
  }
  for(const dx of [-2.53,2.53])box(dx,-.8,bank-2.28,.28,1.50,.32,foundation);
  const utility=finish('#89968c',.26);
  box(4.66,-.30,bank-7.0,1.10,.27,.70,foundation);
  box(4.66,.23,bank-7.0,.88,1.00,.51,utility);
  // Low wetland scrub grows in irregular pockets on the landward side of the south bank.
  for(let k=0;k<24;k++){
    const start=-240+rand()*517,len=4+rand()*14;
    for(let j=0;j<8;j++){
      const px=start+rand()*len,{centre:axis,half:w}=channel(px);
      const z=axis+w+4.4+rand()*2.45,scale=.32+rand()*.65;
      place(canopy,shades[(k+j)%3],px,-.43+scale*.5,z,scale*1.28,scale*.67,scale,0,rand()*5.9);
    }
  }
  // Small changes of grass direction and grass grain are visible at the closer viewpoints.
  const ground=api.ground,old=ground.material.onBeforeCompile;
  ground.material.onBeforeCompile=function(shader,gl){
    old.call(this,shader,gl);
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 parkGrassXZ;')
      .replace('#include <project_vertex>','#include <project_vertex>\nparkGrassXZ=(modelMatrix*vec4(transformed,1.0)).xz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec2 parkGrassXZ;
      float parkValue(vec2 p){return fract(sin(mod(dot(p,vec2(53.13,17.741)),314.159))*17438.524);}
    `).replace('#include <map_fragment>',`#include <map_fragment>
      vec2 p=parkGrassXZ;
      float strips=sin(p.x*.47+p.y*.085+.12*sin(p.y*.091));
      float band=smoothstep(-374.0,-361.0,p.y)*(1.0-smoothstep(-259.0,-250.0,p.y));
      vec2 cell=floor(p*4.3),f=fract(p*4.3);
      f=f*f*(3.0-2.0*f);
      float grain=mix(mix(parkValue(cell),parkValue(cell+vec2(1.0,0.0)),f.x),
        mix(parkValue(cell+vec2(0.0,1.0)),parkValue(cell+1.0),f.x),f.y)-.5;
      float fade=1.0-smoothstep(.20,.95,length(fwidth(p)));
      diffuseColor.rgb*=1.0+strips*.040*band*(1.0-smoothstep(.6,2.8,fwidth(p.x*.47+p.y*.085)))+grain*.095*fade;
    `);
  };
  ground.material.customProgramCacheKey=()=>'park-grass-detail';ground.material.needsUpdate=true;
  return {vergeBeds:bedRows.length,landing:[x,bank-2.62]};
}

export function encloseYard(api){
  const {box,pole,finish,place}=api;
  const steel=finish('#7c8984',.49),wire=finish('#768781',.35),foundation=finish('#99998e');
  function fence(ax,az,bx,bz){
    const dx=bx-ax,dz=bz-az,length=Math.hypot(dx,dz),tilt=-Math.atan2(dz,dx);
    const n=Math.ceil(length/3.1);
    for(let i=0;i<=n;i++){
      const x=ax+dx*i/n,z=az+dz*i/n;
      box(x,-.23,z,.22,.31,.22,foundation);pole(x,.55,z,.048,1.64,steel);
    }
    for(const y of [.13,.70,1.29])box((ax+bx)/2,y,(az+bz)/2,length,.048,.042,wire,0,tilt);
  }
  fence(33,-368,33,-316);fence(33,-368,40,-371.3);fence(40,-371.3,172,-371.3);
  fence(172,-371.3,173.6,-316);
  for(const [a,b] of [[38,50.4],[63.6,98.5],[111.7,150.6],[163.6,169]])fence(a,-310,b,-310);
}

import {makeLampGlints} from "../../industrial-night-fixtures.js";

// Interpolate the nine slices baked from the Blender fixture positions. Lamp
// colour and incidence direction are encoded separately to keep tank walls round.
function shaderSource({levels,width,height,origin,step},direct){
  const layer=levels.slice(1).map((value,i)=>
    "clamp((h - "+levels[i].toFixed(1)+")/"+(value-levels[i]).toFixed(1)+",0.,1.)").join("+");
  return `
    uniform sampler2D xgField;
    uniform sampler2D xgColumns,xgSlots,xgBulbs;
    uniform float xgNight,xgReflectance,xgFieldScale;
    varying vec3 xgWorld;
    int xgColumn(vec3 p){
      ivec3 cell=ivec3(floor((p-vec3(${origin[0]}.0,0.,${origin[1]}.0))/vec3(8.,6.,8.)));
      if(any(lessThan(cell,ivec3(0)))||any(greaterThanEqual(cell,ivec3(${direct.width},${direct.levels},${direct.height}))))return -1;
      ivec3 p3=ivec3(texelFetch(xgColumns,cell.xz,0).rgb*255.+.5);
      int col=p3.r+p3.g*256+p3.b*65536-1;
      return col*${direct.levels}+cell.y;
    }
    vec4 xgSlice(vec2 at,float layer){
      vec2 cell=vec2(mod(layer,3.),floor(layer/3.));
      return texture2D(xgField,(at+cell)/3.);
    }
    vec4 xgIrradiance(vec3 p){
      float h=p.y;
      vec2 at=((p.xz-vec2(${origin[0]}.0,${origin[1]}.0))/${step.toFixed(1)}+.5)/vec2(${width}.0,${height}.0);
      if(at.x<.002||at.x>.998||at.y<.002||at.y>.998)return vec4(0.,0.,.5,.5);
      float level=${layer};
      vec4 a=xgSlice(at,floor(level)),b=xgSlice(at,min(8.,floor(level)+1.));
      return mix(a,b,fract(level));
    }
  `;
}
const illumination=`
if(xgNight>.002){
  vec4 field=xgIrradiance(xgWorld);
  vec3 surfaceNormal=inverseTransformDirection(normal,viewMatrix);
  vec2 flux=field.rg*field.rg*3.25;
  flux/=1.+.71*(flux.x+flux.y);
  vec3 sourceDir=normalize(vec3(field.b-.5,.27,field.a-.5));
  vec3 eye=normalize(cameraPosition-xgWorld);
  float angle=max(0.,dot(surfaceNormal,sourceDir));
  float gleam=pow(max(0.,dot(surfaceNormal,normalize(sourceDir+eye))),14.);
  float horizontal=smoothstep(.65,.95,surfaceNormal.y);
  float diffuse=(.27+angle*.94)*mix(1.,.40,horizontal);
  vec3 incident=flux.r*vec3(1.14,1.06,.89)+flux.g*vec3(1.38,.74,.27);
  float matte=smoothstep(.55,.85,roughnessFactor)*(1.-smoothstep(.13,.36,dot(diffuseColor.rgb,vec3(.22,.69,.09))));
  // A long lens resolves the same pool of light at greater distances.
  float rangeToWork=distance(cameraPosition,xgWorld)*xgFieldScale;
  float remote=smoothstep(143.,510.,rangeToWork);
  float painted=mix(.55,.25,smoothstep(.12,.63,metalnessFactor));
  vec3 body=diffuseColor.rgb*diffuse*mix(painted,1.,remote)+vec3(gleam*mix(.51,.025,matte)*(1.-.89*horizontal)*mix(.16,1.,remote));
  if(xgWorld.x < -1495. && xgWorld.x > -1935. && xgWorld.z < 85. && xgWorld.z > -267. && xgWorld.y>5.){
    // Diffuse reflection along the concrete shell, dimming above the inlet ring.
    body+=vec3(.044,.052,.061)*pow(max(0.,dot(eye,surfaceNormal)),2.);
  }
  float yard=smoothstep(150.,520.,distance(cameraPosition,xgWorld));
  vec3 bounce=diffuseColor.rgb*min(flux.x+flux.y,.9)*vec3(.073,.053,.031);
  totalEmissiveRadiance+=(body*incident*(1.+yard*.46)+bounce)*xgNight*xgReflectance;
}
`;

// At working distance, shade the original PBR maps with the same physical
// lighting loop as the older campus. Keep the baked field for distant areas.
const directLighting=`
#ifdef RE_Direct
if(xgNight>.002){
  float closeLight=1.-smoothstep(143.,510.,distance(cameraPosition,xgWorld)*xgFieldScale);
  int at=closeLight>0.?xgColumn(xgWorld):-1;
  if(at>=0){
    int width=textureSize(xgSlots,0).x;
    ivec2 first=ivec2((at*3)%width,at*3/width);
    vec4 pair=vec4(0.);
    for(int i=0;i<6;i++){
      if((i%2)==0)pair=texelFetch(xgSlots,first+ivec2(i/2,0),0);
      vec2 packedId=(i%2)==0?pair.xy:pair.zw;
      int id=int(dot(packedId,vec2(255.,65280.))+.5)-1;
      if(id<0)break;
      ivec2 texel=ivec2(id%256*3,id/256);
      vec4 bulb=texelFetch(xgBulbs,texel,0);
      vec3 ray=bulb.xyz-xgWorld;
      float d2=dot(ray,ray);
      if(d2<.006)continue;
      vec3 L=normalize(ray);
      float power=abs(bulb.w);
      float beam,cutoff;
      vec3 tint;
      if(bulb.w==0.){
        vec4 axis=texelFetch(xgBulbs,texel+ivec2(1,0),0);
        float cosine=dot(-L,axis.xyz);
        if(cosine<=axis.w)continue;
        vec4 optics=texelFetch(xgBulbs,texel+ivec2(2,0),0);
        float range=optics.x;
        if(d2>=range*range)continue;
        beam=smoothstep(axis.w,optics.y,cosine);
        cutoff=1.-d2*d2/(range*range*range*range);
        power=optics.z;
        tint=vec3(1.,.9263,.85);
      }else{
        float reach=clamp(power*.87,7.5,17.);
        if(d2>=reach*reach)continue;
        beam=.14+.86*smoothstep(-.15,.61,L.y);
        cutoff=1.-d2/(reach*reach);
        tint=bulb.w<0.?vec3(1.43,.82,.31):vec3(1.12,1.029,.894);
      }
      IncidentLight fitting;
      fitting.direction=mat3(viewMatrix)*L;
      float bed=bulb.w==0.?1.:1.22+1.8*smoothstep(120.,560.,distance(cameraPosition,xgWorld));
      fitting.color=tint*(xgNight*xgReflectance*closeLight*power*bed*cutoff*cutoff*beam/max(d2,.55));
      fitting.visible=true;
      RE_Direct(fitting,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
    }
  }
}
#endif
`;

function localFixtures(T,file,grid,lamps){
  const start=file.start+grid.offset;
  const columns=new Uint8Array(file.raw,start,grid.width*grid.height*4);
  const stride=grid.columns*grid.levels*3;
  const slots=new Uint8Array(file.raw,start+columns.byteLength,stride*grid.rows*4);
  const lights=new Float32Array(Math.ceil(lamps.length/256)*256*12);
  lamps.forEach(([x,y,z,kind,power,spread,dx,dy,dz,angle,watts,reach],i)=>{
    // The original tank yard uses paired mast and ground floodlights. A zero
    // in the fourth channel selects that fixture's direction and beam profile.
    if(kind>=4){
      const a=angle*Math.PI/180;
      lights.set([x,y,z,0,dx,dy,dz,Math.cos(a),reach,Math.cos(a*.54),watts*.73*1.65,0],12*i);
      return;
    }
    const intensity=spread<6?12.7:(spread*spread*.42*power);
    lights.set([x,y-.29,z,kind===1?-intensity:intensity],12*i);
  });
  const textures={
    xgColumns:new T.DataTexture(columns,grid.width,grid.height),
    xgSlots:new T.DataTexture(slots,stride,grid.rows),
    xgBulbs:new T.DataTexture(lights,768,lights.length/3072,T.RGBAFormat,T.FloatType)
  };
  for(const texture of Object.values(textures))texture.needsUpdate=true;
  return textures;
}

// Scattered light above working decks is occluded by the plant in front.
// Each patch follows its actual luminaires, with less bloom close to the eye.
function plantHaze(T,lamps,strength){
  const cells=new Map();
  for(const [x,y,z,kind] of lamps){
    if(kind>2||y<6)continue;
    const key=Math.round(x/62)*1000+Math.round(z/62);
    let cell=cells.get(key);
    if(!cell){cell={x:0,y:0,z:0,count:0,warm:0};cells.set(key,cell);}
    cell.x+=x;cell.y+=y;cell.z+=z;cell.count++;if(kind===1)cell.warm++;
  }
  const rows=Array.from(cells.values()).filter(cell=>cell.count>=7);
  const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,fog:false,toneMapped:false,blending:2});
  mat.customProgramCacheKey=()=>"work-light-haze";
  mat.onBeforeCompile=shader=>{
    shader.uniforms.glowAmount=strength;
    shader.vertexShader="varying float hazeGain;varying vec2 hazeUv;\n"+shader.vertexShader.replace("#include <project_vertex>",`
      vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      float depth=-mvPosition.z;
      hazeGain=length(instanceMatrix[2].xyz)*smoothstep(80.,340.,depth)*(1.-smoothstep(1800.,3700.,depth));
      mvPosition.xy+=position.xy*vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
      gl_Position=projectionMatrix*mvPosition;
      hazeUv=uv-.5;`);
    shader.fragmentShader="uniform float glowAmount;varying float hazeGain;varying vec2 hazeUv;\n"+shader.fragmentShader.replace("#include <map_fragment>",`
      float scatter=exp(-20.*dot(hazeUv,hazeUv));
      diffuseColor.a=glowAmount*hazeGain*scatter;
      if(diffuseColor.a<.003)discard;`);
  };
  const mist=new T.InstancedMesh(new T.PlaneGeometry(1,1),mat,rows.length);
  mist.name="装置区 · 灯光散射";
  // The billboard spans the whole deck. Fade its intensity after the lamps rise.
  mist.userData.buildPhase="base";
  const pose=new T.Object3D(),color=mat.color.clone(),gold=color.clone().setHex(0xffab50);
  rows.forEach(({x,y,z,warm,count:n},i)=>{
    pose.position.set(x/n,y/n+5,z/n);
    const weight=Math.min(1.36,Math.sqrt(n/65));
    pose.scale.set(192,137+weight*54,.029*weight);
    pose.updateMatrix();mist.setMatrixAt(i,pose.matrix);
    mist.setColorAt(i,color.setHex(0xffd898).lerp(gold,warm/n));
  });
  mist.raycast=()=>{};mist.renderOrder=2;mist.computeBoundingSphere();
  return mist;
}

export function extensionLighting(T,file,root,finishes,viewport){
  const {field,lamps,direct}=file.gltf.asset.extras;
  const textures=localFixtures(T,file,direct,lamps);
  const w=field.width*3,h=field.height*3;
  const data=new Uint8Array(file.raw,file.start+field.offset,w*h*4);
  const map=new T.DataTexture(data,w,h);
  map.magFilter=map.minFilter=1006;map.needsUpdate=true;
  const strength={value:0},scale={value:1},source=shaderSource(field,direct);
  const installed=new WeakSet();
  function applyField(material){
    if(installed.has(material)||!material.isMeshStandardMaterial||["warm","white","beacon"].includes(material.name))return;
    installed.add(material);
    const reflectance=finishes.includes(material) ? .98 : .61;
    const windows=material.name==="window"?`
    if(xgNight>.001){
      vec2 coord=vec2((xgWorld.x+xgWorld.z)/3.7,xgWorld.y/4.26);
      float glazing=fract(sin(dot(floor(coord),vec2(78.32,13.7)))*36871.19);
      float trim=smoothstep(.015,.055,fract(coord.x))*(1.-smoothstep(.95,.992,fract(coord.x)));
      totalEmissiveRadiance*=trim*(.08+.99*smoothstep(.36,.81,glazing))*(.62+.38*glazing);
    }`:"";
    const prior=material.onBeforeCompile,priorKey=material.customProgramCacheKey();
    material.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);
      shader.uniforms.xgField={value:map};shader.uniforms.xgNight=strength;
      shader.uniforms.xgReflectance={value:reflectance};
      shader.uniforms.xgFieldScale=scale;
      for(const [key,value] of Object.entries(textures))shader.uniforms[key]={value};
      shader.vertexShader="varying vec3 xgWorld;\n"+shader.vertexShader.replace("#include <project_vertex>",`
        #include <project_vertex>
        vec4 xgVertex=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          xgVertex=instanceMatrix*xgVertex;
        #endif
        xgWorld=(modelMatrix*xgVertex).xyz;
      `);
      shader.fragmentShader=source+shader.fragmentShader
        .replace("#include <emissivemap_fragment>","#include <emissivemap_fragment>\n"+illumination+windows)
        .replace("#include <lights_fragment_end>",directLighting+"\n#include <lights_fragment_end>");
    };
    material.customProgramCacheKey=()=>priorKey+"/xigu-light-field"+(windows?"/windows":"");
    material.needsUpdate=true;
  }
  finishes.forEach(applyField);
  const glints=makeLampGlints(T,lamps.map(([x,y,z,kind,power,spread,dx,dy,dz])=>kind>=4?
    {at:[x,y,z],axis:[dx,dy,dz],kind:"mast"}:{at:[x,y+.18,z],axis:[0,1,0],kind:"area"}),viewport);
  const color=finishes[0].color.clone();
  lamps.forEach((row,i)=>glints.mesh.setColorAt(i,color.setHex(row[3]===1?0xffbb62:row[3]===3?0xff3928:0xfffbed)));
  glints.mesh.name="扩建区 · 工作灯";
  const scatter={value:0},haze=plantHaze(T,lamps,scatter);
  root.add(glints.mesh,haze);
  return {
    buildLighting:{strength,scatter},
    illuminate(object){
      object.traverse(part=>{
        if(!part.isMesh)return;
        if(Array.isArray(part.material))part.material.forEach(applyField);
        else applyField(part.material);
      });
    },
    update(amount,camera){
      strength.value=scatter.value=amount;
      scale.value=Math.max(.23,Math.min(1,2.35/camera.projectionMatrix.elements[5]));
      haze.visible=glints.mesh.visible=amount>.005;
      if(glints.mesh.visible)glints.update(amount*Math.max(.74,1.17-camera.position.y*.00013));
    },
    dispose(){map.dispose();Object.values(textures).forEach(t=>t.dispose());}
  };
}

const ns='http://www.w3.org/2000/svg';
export function createFieldMap(viewport,api){
  const overlay=document.createElement('div');overlay.className='field-map-overlay';
  const svg=document.createElementNS(ns,'svg');overlay.append(svg);viewport.append(overlay);
  let markers=[],paths=[],wireParts=[],last=0,frame=0;
  function draw(now){
    frame=requestAnimationFrame(draw);
    if(now-last<50||document.hidden)return;last=now;
    for(const {element,position} of markers){
      const projected=api.project(typeof position==='function'?position():position);
      element.hidden=!projected?.visible;
      if(!element.hidden)element.style.transform='translate('+projected.x+'px,'+projected.y+'px) translate(-50%,-100%)';
    }
    for(const {element,points} of paths){
      const segments=[];let pen=false;
      for(const point of points){
        const p=api.project(point);
        if(p?.inFront){segments.push((pen?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1));pen=true}else pen=false;
      }
      element.setAttribute('d',segments.join(' '));
    }
  }
  function clear(){
    for(const item of [...markers,...paths])item.element.remove();
    markers=[];paths=[];
  }
  function marker(label,position,kind,action){
    const element=document.createElement('button');element.type='button';
    element.className='field-pin '+kind;element.dataset.fieldMarker=kind;element.textContent=label;
    element.onclick=action;element.hidden=true;overlay.append(element);markers.push({element,position});
  }
  function path(points,kind){
    const element=document.createElementNS(ns,'path');element.setAttribute('class',kind);svg.append(element);paths.push({element,points});
  }
  function restore(){
    for(const {mesh,original,wire} of wireParts){if(mesh.material===wire)mesh.material=original;for(const mat of Array.isArray(wire)?wire:[wire])mat.dispose()}
    wireParts=[];
  }
  function wireframe(tag,unit){
    restore();const tags=new Set(tag?[tag]:api.manifest.items.filter(d=>unit&&d.unit===unit).map(d=>d.tag));
    api.root()?.traverse(mesh=>{
      if(!mesh.isMesh||!mesh.material)return;
      let owned=false;
      for(let node=mesh;node;node=node.parent){if(tags.has(node.userData?.equipment_tag)||tags.has(node.name)){owned=true;break}}
      if(!owned)return;
      const original=mesh.material;
      const make=material=>{const w=material.clone();w.wireframe=true;w.transparent=true;w.opacity=.57;w.depthWrite=false;return w};
      const wire=Array.isArray(original)?original.map(make):make(original);
      mesh.material=wire;wireParts.push({mesh,original,wire});
    });
    return wireParts.length>0;
  }
  frame=requestAnimationFrame(draw);
  return {marker,path,clear,wireframe,restore,dispose(){cancelAnimationFrame(frame);restore();clear();overlay.remove()}};
}


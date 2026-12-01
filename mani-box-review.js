const labels={BULGE:'鼓包',CRACK:'裂纹',FROST:'结霜',INDICATOR:'指示灯',CORROSION:'锈蚀',LIQUID_LEAK:'液体泄漏'};
const decisions={new:'未处理',confirmed:'确认',rejected:'否决',corrected:'改类或改框',added:'补标'};
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const px=(box,width,height)=>box.map((v,i)=>v*(i%2?height:width));
const option=(value,text)=>{const node=el('option',text);node.value=value;return node;};

export function showBoxReview({host,figure,record,request,path,readOnly}){
  const panel=el('section');panel.className='box-review';
  const rows=el('div');rows.className='box-review-rows';
  const status=el('p');status.setAttribute('role','status');
  const {width,height}=record;
  const original=record.analysis.detections;
  let stored=record.boxReview?.rows||[],revision=record.boxReview?.revision||0;
  const editors=[];
  panel.append(el('h4','逐框复核'),rows);
  host.append(panel);

  let drawing=null, start=null;
  const ns='http://www.w3.org/2000/svg';
  const overlay=document.createElementNS(ns,'svg');
  const outline=document.createElementNS(ns,'rect');
  overlay.setAttribute('viewBox',`0 0 ${width} ${height}`);
  overlay.setAttribute('aria-hidden','true');
  outline.setAttribute('fill','none');
  outline.setAttribute('stroke','#6fffe9');
  outline.setAttribute('stroke-dasharray','5 3');
  outline.setAttribute('stroke-width','2');
  outline.setAttribute('vector-effect','non-scaling-stroke');
  overlay.append(outline);figure.append(overlay);
  function drawnBox(end){
    return [Math.min(start[0],end[0]),Math.min(start[1],end[1]),Math.abs(start[0]-end[0]),Math.abs(start[1]-end[1])];
  }
  function showOutline(box){
    ['x','y','width','height'].forEach((attr,index)=>outline.setAttribute(attr,box[index]));
  }
  function point(event){
    const rect=figure.querySelector('img').getBoundingClientRect();
    const scale=Math.min(rect.width/width,rect.height/height);
    const left=rect.left+(rect.width-width*scale)/2,top=rect.top+(rect.height-height*scale)/2;
    return [Math.max(0,Math.min(width,(event.clientX-left)/scale)),
      Math.max(0,Math.min(height,(event.clientY-top)/scale))];
  }

  function stopDrawing(){
    drawing=null;start=null;figure.classList.remove('box-review-drawing');
  }

  figure.addEventListener('pointerdown',event=>{
    if(!drawing||event.button!==0)return;
    event.preventDefault();
    start=point(event);figure.setPointerCapture(event.pointerId);
  });
  figure.addEventListener('pointermove',event=>{
    if(drawing&&start)showOutline(drawnBox(point(event)));
  });
  figure.addEventListener('pointerup',event=>{
    if(!drawing||!start)return;
    const box=drawnBox(point(event));
    showOutline(box);
    const selected=drawing;
    stopDrawing();
    if(box[2]<1||box[3]<1){
      status.textContent='框太小，请重新在原图拖出一个矩形。';
    }else{
      selected.fields.forEach((field,index)=>{field.value=String(+box[index].toFixed(3));});
      status.textContent='已填入所画框，保存逐框复核后生效。';
    }
    selected.row.scrollIntoView({block:'nearest'});
  });
  figure.addEventListener('pointercancel',stopDrawing);


  function add(candidateIndex,existing,added=false){
    const candidate=original[candidateIndex]||{};
    const row=el('details');
    const summary=el('summary');
    const title=added?'人工补标':`#${candidateIndex+1} ${labels[candidate.class]} · ${(candidate.confidence*100).toFixed(1)}%`;
    row.append(summary);
    const decision=el('select');
    const choices=added?['added']:['new','confirmed','rejected','corrected'];
    for(const key of choices)decision.append(option(key,decisions[key]));
    decision.value=existing?.decision||(added?'added':'new');
    const action=el('label','复核结论');action.append(decision);
    if(!added)row.append(action);
    const geometry=el('div');geometry.className='box-review-geometry';
    const classInput=el('select');
    for(const [label,name] of Object.entries(labels))classInput.append(option(label,name));
    classInput.value=existing?.class||candidate.class||'LIQUID_LEAK';
    const classLabel=el('label','类别');classLabel.append(classInput);geometry.append(classLabel);
    const box=existing?.box||candidate.box||[0,0,0,0];
    const fields=px(box,width,height).map((value,index)=>{
      const field=el('input');field.type='number';field.min=index<2?'0':'0.01';
      field.step='any';field.max=String(index%2?height:width);field.value=String(+value.toFixed(4));
      const label=el('label',['左上 X','左上 Y','宽度','高度'][index]);
      label.append(field);geometry.append(label);
      return field;
    });
    function refresh(){
      summary.textContent=title+' · '+decisions[decision.value];
      geometry.hidden=!['corrected','added'].includes(decision.value);
    }
    decision.addEventListener('change',refresh);
    const editor={row,read(){
      const value=decision.value;
      if(value==='new')return null;
      const entry={candidateIndex,decision:value};
      if(value==='added'||value==='corrected'){
        const values=fields.map(field=>field.valueAsNumber);
        const [x,y,w,h]=values;
        if(!values.every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>width+0.001||y+h>height+0.001){
          row.open=true;throw Error(title+' 的框超出原图，或宽高为零。');
        }
        entry.class=classInput.value;
        entry.box=values.map((v,i)=>v/(i%2?height:width));
      }
      return entry;
    }};
    if(!readOnly){
      const draw=el('button','在原图上画框');draw.type='button';
      draw.addEventListener('click',()=>{
        drawing={row,fields};
        figure.classList.add('box-review-drawing');
        figure.scrollIntoView({block:'center'});
        status.textContent='请在原图上拖出一个矩形。';
      });
      geometry.append(draw);
    }
    row.append(geometry);
    if(added&&!readOnly){
      const remove=el('button','移除这条补标');remove.type='button';
      remove.addEventListener('click',()=>{editors.splice(editors.indexOf(editor),1);row.remove();});
      row.append(remove);
    }
    for(const input of [decision,classInput,...fields])input.disabled=readOnly;
    row.open=added&&!readOnly;
    editors.push(editor);rows.append(row);refresh();
  }

  const indexed=new Map(stored.filter(row=>row.candidateIndex!==null).map(row=>[row.candidateIndex,row]));
  original.forEach((_,index)=>add(index,indexed.get(index)));
  stored.filter(row=>row.candidateIndex===null).forEach(row=>add(null,row,true));
  if(!original.length)panel.insertBefore(el('p','模型未给出候选框。'),rows);
  const actions=el('div');actions.className='capture';
  const exportButton=el('button','导出已保存标注');exportButton.type='button';
  exportButton.disabled=revision===0;
  exportButton.addEventListener('click',()=>{
    const payload={imageFile:record.id+'.jpg',width,height,recordId:record.id,equipmentId:record.equipmentId,
      imageSha256:record.analysis.imageSha256,modelSha256:record.analysis.modelSha256,
      coordinateFormat:'normalized_top_left_xywh',candidateBoxes:original,review:stored,revision};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const link=el('a');link.href=url;link.download=record.id+'.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  if(!readOnly){
    const addButton=el('button','补标漏检');addButton.type='button';
    addButton.addEventListener('click',()=>{
      if(editors.length>=200){status.textContent='此照片已达到 200 条标注上限。';return;}
      add(null,null,true);editors.at(-1).row.scrollIntoView({block:'nearest'});
    });
    const save=el('button','保存逐框复核');save.type='button';
    save.addEventListener('click',async()=>{
      save.disabled=true;
      try{
        const review=editors.map(editor=>editor.read()).filter(Boolean);
        const response=await request(path+'/detections',{revision,rows:review});
        stored=response.boxReview.rows;revision=response.boxReview.revision;
        exportButton.disabled=false;status.textContent='已保存 '+stored.length+' 条逐框复核。';
      }catch(e){status.textContent=e.message;}
      finally{save.disabled=false;}
    });
    actions.append(addButton,save);
  }
  actions.append(exportButton);panel.append(actions,status);
  if(!readOnly)panel.append(el('p',`原图 ${width}×${height}，框坐标按原图像素填写。`));
}

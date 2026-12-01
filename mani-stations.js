import {middleEntrances, perimeterRoute} from "./mani-course-route.js";

const key='chempatrol.six-fixed-v1';

export function patrolCamera(el,onFrame){
  const screen=el('station-camera'),message=el('station-camera-state'),axes=el('station-camera-feedback');
  const ctx=screen.getContext('2d');
  const host=(typeof location!=='undefined'&&location.hostname)?(location.hostname.includes(':')?`[${location.hostname}]`:location.hostname):'127.0.0.1';
  const frameUrl=`http://${host}:18746/frame`;
  let session=null;

  function offline(text){
    if(screen.hidden&&message.textContent===text)return;
    screen.hidden=true;
    message.textContent=text;
    axes.textContent='';
    onFrame(null);
  }

  async function update(current){
    if(current!==session)return;
    let delay=0;
    try{
      if(document.hidden){delay=350;return;}
      const response=await fetch(frameUrl+current.cursor,{
        cache:'no-store',signal:AbortSignal.any([current.stop.signal,AbortSignal.timeout(1400)])
      });
      if(current!==session)return;
      if(response.status===204){
        if(performance.now()-current.lastDraw>1050)offline('等待相机新帧');
        return;
      }
      if(!response.ok)throw Error();
      const f=await response.json();
      if(current!==session)return;
      if(!f.jpeg||!f.tankMode||!Number.isFinite(f.ageMs)||f.ageMs>650){
        offline('等待车载相机的近罐画面');
        current.cursor='';
        delay=350;
        return;
      }
      const key=f.source+'/'+f.seq;
      if(f.source&&Number.isInteger(f.seq)&&Number.isInteger(f.revision)){
        current.cursor='?'+new URLSearchParams({source:f.source,seq:f.seq,revision:f.revision});
      }else delay=80;
      if(key===current.lastKey){
        if(performance.now()-current.lastDraw>1050)offline('等待相机新帧');
        return;
      }

      const img=new Image();
      img.src='data:image/jpeg;base64,'+f.jpeg;
      await img.decode();
      if(current!==session||document.hidden)return;
      current.lastKey=key;
      current.lastDraw=performance.now();
      screen.hidden=false;
      ctx.drawImage(img,0,0,screen.width,screen.height);
      const title=document.getElementById('station-camera-title');
      if(title)title.textContent=f.ribbedTarget?'横纹白色大罐跟踪':'最近罐体跟踪';
      const seen=f.state==='tracking'&&Array.isArray(f.box);
      if(seen){
        const [x,y,w,h]=f.box,estimated=['optical','associated'].includes(f.tankEvidence);
        ctx.strokeStyle=estimated?'#ffd27e':'#56f5bb';ctx.lineWidth=3;ctx.setLineDash(estimated?[8,5]:[]);
        ctx.strokeRect(x*screen.width,y*screen.height,w*screen.width,h*screen.height);ctx.setLineDash([]);
        const method={optical:'画面特征续跟',associated:'弱检测续跟'};
        const target=f.tankTarget!=null?' #'+f.tankTarget:'';
        message.textContent=(method[f.tankEvidence]||(f.ribbedTarget?'正在跟踪横纹白色大罐':'正在跟踪罐体'))+target;
      }else if(f.ribbedTarget)message.textContent=f.state==='tank-range-wait'?'正在核对白罐距离':'正在寻找横纹白色大罐';
      else message.textContent=({'tank-map-search':'正在转向近罐','tank-range-wait':'正在核对最近罐距离','tank-switching':'正在核对更近的罐体',reacquiring:'正在找回罐体'})[f.state]||'正在搜索近罐';
      if(f.servo==='offline')message.textContent='云台离线，跟踪暂停';
      onFrame(f);
      axes.textContent=f.servo==='offline'?(f.servoDetail||'云台离线'):
        Number.isFinite(f.axesDeltaMs)?'双轴回读与画面相差 '+Math.abs(f.axesDeltaMs).toFixed(0)+' ms':'';
    }catch{
      if(current!==session)return;
      current.cursor='';
      delay=350;
      if(performance.now()-current.lastDraw>1050)offline('跟踪画面连接中断，正在重试');
    }finally{
      if(current===session)current.timer=setTimeout(()=>void update(current),delay);
    }
  }

  return (state,visible)=>{
    const id=visible&&state?.active&&state.routeProfile==='six-fixed-v1'?state.runId:null;
    if(id===(session?.id??null))return;
    const previous=session;
    session=id?{id,stop:new AbortController(),timer:null,cursor:'',lastKey:'',lastDraw:-Infinity}:null;
    previous?.stop.abort();
    clearTimeout(previous?.timer);
    offline(session?'正在连接车载画面':'');
    if(session)void update(session);
  };
}

export function stationPlanner(el,onSelection){
  const panel=el('station-plan'),map=el('station-map'),canvas=el('station-lane');
  let spec=null,order=null,picking=[],finish='return',locked=false,lastState=null,lastDraw='',recent=null;
  function valid(values){return Array.isArray(values)&&values.length===6&&new Set(values).size===6&&values.every(id=>spec.stations.some(s=>s.id===id));}
  function save(){try{localStorage.setItem(key,JSON.stringify({order,finish}));}catch{}}
  function ids(){return spec.stations.map(s=>s.id);}
  function reorder(source,destination){
    const next=[...selected()],at=next.indexOf(source),to=next.indexOf(destination);
    if(locked||at<0||to<0||at===to)return;
    next.splice(at,1);next.splice(to,0,source);edit(next);
  }
  function selected(){return locked&&lastState?.stationOrder||order||ids();}
  function edit(ids,partial=[]){order=ids;picking=partial;lastDraw='';if(!picking.length)save();render(lastState,locked);}
  function selection(){
    const chosen=locked?[]:picking.length?picking:(order||[]);
    const at=picking.length?chosen.length-2:0;
    const preview=chosen.length<2?null:{from:chosen[at],to:chosen[at+1]};
    return {order:chosen,locked,preview};
  }
  function pick(id){
    if(locked||!spec?.stations.some(s=>s.id===id)||picking.includes(id))return;
    const next=[...picking,id];
    if(next.length===spec.stations.length)edit(next);
    else edit(order,next);
  }
  function project(p){return [p[0]/spec.sizeM[0]*canvas.width,(1-p[1]/spec.sizeM[1])*canvas.height];}
  function lane(){
    const ctx=canvas.getContext('2d'),line=spec.perimeter;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#102831';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle='#203b43';ctx.lineWidth=1;
    for(let x=0;x<=canvas.width;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.stroke();}
    for(let y=0;y<=canvas.height;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);ctx.stroke();}
    for(const [a,b,c,d] of spec.islandsM){
      const [x,y]=project([a,d]),[right,bottom]=project([c,b]);
      ctx.fillStyle='#233f47';ctx.fillRect(x,y,right-x,bottom-y);
      ctx.strokeStyle='#506771';ctx.strokeRect(x,y,right-x,bottom-y);
      ctx.save();ctx.beginPath();ctx.rect(x,y,right-x,bottom-y);ctx.clip();ctx.strokeStyle='#2b4850';
      for(let k=x-(bottom-y);k<right;k+=18){ctx.beginPath();ctx.moveTo(k,y);ctx.lineTo(k+bottom-y,bottom);ctx.stroke();}
      ctx.restore();
      ctx.fillStyle='#a2bcc0';ctx.textAlign='center';ctx.font='17px "Microsoft YaHei UI",sans-serif';
      ctx.fillText('设备区',(x+right)/2,(y+bottom)/2);
    }
    function stroke(points,color,width,dashes=[]){
      ctx.beginPath();points.forEach((p,i)=>{const [x,y]=project(p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dashes);ctx.stroke();ctx.setLineDash([]);
    }
    stroke([...line,line[0]],'#294752',19);
    stroke([...line,line[0]],'#8eafb3',2.7,[8,6]);
    const entrances=middleEntrances(spec);
    if(entrances)stroke(entrances,'#d8a064',3,[2,8]);
    const displayed=selected(),seen=locked?lastState?.stationPassages||[]:[];
    const marks=picking.length?picking:displayed;
    const current=locked?lastState?.printPose:null;
    const next=spec.stations.find(v=>v.id===marks[locked?seen.length:1]);
    const to=next||(locked&&seen.length===6&&lastState?.finishMode==='return'&&lastState.departurePrint?{xy:lastState.departurePrint}:null);
    const from=current||spec.stations.find(v=>v.id===marks[0])?.xy;
    if(from&&to&&(locked||order||picking.length>1)){
      const actual=locked&&lastState?.stationLegs?.[seen.length]?.direction;
      const direction=actual || (locked&&lastState?.stationAutomatic&&seen.length>0 ? 'cw' : null);
      const segment=perimeterRoute(line,from,to.xy,direction);
      if(segment)stroke(segment.points,'#59d6c2',6);
    }
    const position=current || (lastState?.stopConfirmed===true && lastState.printPose);
    const marker=el('station-pose');
    marker.hidden=!(position?.length===3 && position.every(Number.isFinite));
    if(!marker.hidden){
      marker.style.left=100*position[0]/spec.sizeM[0]+'%';
      marker.style.top=100*(1-position[1]/spec.sizeM[1])+'%';
      marker.style.setProperty('--heading',-position[2]+'rad');
    }
  }
  function render(state,busy=false){
    locked=busy;lastState=state?.routeProfile==='six-fixed-v1'?state:null;
    if(!spec)return;
    const running=Boolean(lastState?.active),actual=selected(),arrived=lastState?.stationPassages||[];
    const history=el('station-result');
    if(lastState?.active===false&&arrived.length&&lastState.runId!==recent?.id){
      recent={id:lastState.runId,stationPassages:arrived.map(({id})=>({id})),stationTotal:lastState.stationTotal,stopConfirmed:lastState.stopConfirmed};
      try{localStorage.setItem(key+'.receipt',JSON.stringify(recent));}catch{}
    }
    const receipt=recent,previous=receipt?.stationPassages||[];
    history.hidden=running||!previous.length;
    if(!history.hidden){
      const stopped=receipt.stopConfirmed?' · 已停稳':'';
      history.textContent='上次到点 '+previous.length+'/'+(receipt.stationTotal ?? 6)+'　'+previous.map(v=>v.id).join(' → ')+stopped;
    }
    const markerKey=JSON.stringify([actual,picking,locked,arrived.map(v=>v.id),finish,order===null,lastState?.runId,lastState?.phase]);
    if(markerKey!==lastDraw){
      lastDraw=markerKey;
      el('station-reset').disabled=locked||(!order&&!picking.length);
      el('station-finish').disabled=locked;el('station-finish').value=running?lastState.finishMode||finish:finish;
      el('run-six').disabled=el('run').disabled||locked||picking.length>0;
      el('station-undo').hidden=locked||!picking.length;
      const sequence=el('station-sequence');
      sequence.textContent=picking.length?'已选 '+picking.length+'/6　'+picking.join(' → '):running&&lastState.stationOrder?'本次点序　'+actual.join(' → '):order?'自定顺序　'+order.join(' → '):'自动顺时针 · 点击点位调序';
      map.querySelectorAll('button').forEach(b=>{
        const id=b.dataset.station;b.disabled=locked;
        b.dataset.visited=String(Boolean(running&&arrived.some(v=>v.id===id)));
        b.dataset.selected=String(picking.includes(id));
        b.dataset.next=String(Boolean(running&&id===actual[arrived.length]));
        b.setAttribute('aria-pressed',String(picking.includes(id)));
      });
      const list=el('station-list');list.replaceChildren();
      actual.forEach((id,i)=>{
        const row=document.createElement('li'),label=document.createElement('span');
        label.textContent=id+'　'+spec.stations.find(v=>v.id===id).name;row.append(label);
        row.draggable=!locked;row.dataset.stationRow=id;
        row.ondragstart=e=>{e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move';};
        row.ondragover=e=>{if(!locked)e.preventDefault();};
        row.ondrop=e=>{e.preventDefault();reorder(e.dataTransfer.getData('text/plain'),id);};
        for(const [delta,mark,title] of [[-1,'↑','上移'],[1,'↓','下移']]){
          const b=document.createElement('button');b.type='button';b.textContent=mark;
          b.setAttribute('aria-label',title+' '+id);b.disabled=locked||i+delta<0||i+delta>=6;
          b.onclick=()=>reorder(id,actual[i+delta]);row.append(b);
        }
        list.append(row);
      });
      onSelection?.(selection());
    }
    lane();
  }
  return {
    load(data){
      if(!Array.isArray(data?.stations)||data.stations.length!==6||!Array.isArray(data.perimeter))throw Error('station map unavailable');
      spec=data;
      el('map-scale').textContent=spec.sizeM.map(x=>x.toFixed(1)).join(' × ')+' m';
      try{
        const saved=JSON.parse(localStorage.getItem(key+'.receipt'));
        if(Array.isArray(saved?.stationPassages)&&saved.stationPassages.length<=6&&saved.stationPassages.every(v=>spec.stations.some(s=>s.id===v.id)))recent=saved;
      }catch{}
      try{const saved=JSON.parse(localStorage.getItem(key));if(valid(saved?.order))order=saved.order;if(saved?.finish==='last')finish='last';}catch{}
      for(const s of spec.stations){
        const b=document.createElement('button');b.type='button';b.className='station-pin';b.dataset.station=s.id;
        b.style.left=(100*s.xy[0]/spec.sizeM[0])+'%';b.style.top=(100*(1-s.xy[1]/spec.sizeM[1]))+'%';
        b.textContent=s.id;b.title=s.name;b.setAttribute('aria-label',s.id+' '+s.name);
        b.onclick=()=>pick(s.id);
        map.append(b);
      }
      el('station-reset').onclick=()=>edit(null);
      el('station-undo').onclick=()=>{if(!locked&&picking.length)edit(order,picking.slice(0,-1));};
      el('station-finish').onchange=e=>{finish=e.target.value;save();render(lastState,locked);};
      panel.hidden=false;render(null,false);
    },
    restore(receipt){if(!recent&&receipt)recent=receipt;render(lastState,locked);},
    render,pick,selection,ready:()=>Boolean(spec)&&!picking.length,
    request:()=>({...(order?{stationOrder:[...order]}:{}),finishMode:finish})
  };
}

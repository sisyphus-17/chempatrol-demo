import {navigationService as api,escapeHtml as esc,incidentHref,modal,readJson,stamp} from './field-ui.js';
import {cameraHref} from './mani-link.js';
export const taskLabels={queued:'待调度',simulating:'仿真行驶中',paused:'仿真已暂停',running:'实车执行中',arrived:'到点待复核',failed:'执行失败',cancelled:'已终止',reviewed:'已回挂原报警',held:'实车已暂停',awaitingStop:'等待底盘静止反馈'};
export function renderTask(host,{task,observation,navigation,alarm,command,notify,capture}){
  function button(label,handler,disabled=false){
    const node=document.createElement('button');node.type='button';node.textContent=label;node.disabled=disabled;
    node.onclick=async()=>{node.disabled=true;try{await handler()}catch(e){notify(e.message)}finally{if(node.isConnected)node.disabled=disabled}};
    actions.append(node);return node;
  }
  function link(label,href){const a=document.createElement('a');a.href=href;a.textContent=label;actions.append(a)}
  const heading=document.createElement('div');heading.className='field-heading';
  heading.innerHTML='<h3>MANI 派车复核</h3><span>'+esc(task?taskLabels[task.state]:'未派车')+'</span>';
  const details=document.createElement('p'),summary=document.createElement('p'),actions=document.createElement('div');actions.className='field-actions';
  details.textContent=navigation?(navigation.stale&&navigation.phase!=='offline'?'实车定位已过期':navigation.ready?(navigation.calibrated?'实车定位就绪':'实车已连接 · 等待标定'):navigation.phase==='offline'?'实车离线':'实车 '+navigation.phase):'实车状态尚未取得';
  if(task?.state==='running'&&navigation?.mission?.id===task.runId)details.textContent+=' · '+(navigation.mission.progress?.stage||'执行中')+' · '+(navigation.receivedAt?stamp(navigation.receivedAt):'等待反馈');
  const pose=document.createElement('p');pose.dataset.fieldVehicle='';host.replaceChildren(heading,details,pose,summary,actions);
  const post=(action,extra={})=>command({action,alarmId:alarm.id,version:task?.version,...extra});
  if(!task){
    summary.textContent='任务将关联当前报警和设备 '+alarm.deviceId;
    button('派车复核',()=>post('dispatch'),alarm.state==='handled');
    if(alarm.state!=='handled')link('手动接管复查',cameraHref(location,{equipmentId:alarm.deviceId||'',alarmId:alarm.id,robotId:'MANI-01',takeover:'1'},'live'));
    return;
  }
  const target={equipmentId:task.deviceId,taskId:task.id,alarmId:alarm.id,robotId:'MANI-01'};
  const patrolLink=cameraHref(location,target,'patrol');
  const takeoverLink=cameraHref(location,{...target,takeover:'1'},'live');
  summary.textContent=task.mode==='simulation'?'仿真观察点 · '+(task.observation?.label||'未登记'):'实车观察点 · '+(observation?.name||'待登记');
  if(['queued','failed','cancelled','paused','held'].includes(task.state)){
    if(task.state!=='held')button(task.state==='paused'?'继续仿真':'开始仿真复核',()=>post('simulate'),!task.observation);
    if(task.state!=='paused'){
      if(observation)link('进入厂区巡检',patrolLink);
      if(task.state!=='held')button(observation?'更新实车观察点':'登记实车观察点',async()=>{
        const d=modal('登记实车观察点','<p>可使用本机已保存的路线草稿定位观察点。</p><form class="field-form"><label>观察点名称<input required maxlength="80" name="name"></label><p data-route></p><button type="submit">绑定已保存路线</button><p role="status"></p></form>');
        const f=d.querySelector('form');
        let draft;try{draft=JSON.parse(localStorage.getItem('chempatrol.navigation.drawn-route.v1'))}catch{}
        f.querySelector('[data-route]').textContent=draft?.points?.length?'当前草稿 · '+draft.points.length+' 个顶点，终点 '+draft.points.at(-1).u.toFixed(3)+', '+draft.points.at(-1).v.toFixed(3):'当前尚无路线草稿';
        f.querySelector('[type=submit]').disabled=!(draft?.points?.length>=2);
        f.onsubmit=async e=>{e.preventDefault();try{await post('observation',{name:f.elements.name.value,points:draft.points,printMapId:draft.printMapId});d.close()}catch(err){f.querySelector('[role=status]').textContent=err.message}};
      });
    }
  }
  if(task.state==='simulating')button('暂停仿真',()=>post('pause'));
  if(['queued','simulating','paused','held'].includes(task.state))button('终止任务',()=>post('cancel'));
  if(task.state==='running'){link('查看厂区巡检',patrolLink);if(alarm.state!=='handled')link('手动接管复查',takeoverLink);}
  if(['queued','failed','cancelled','paused','held'].includes(task.state)&&alarm.state!=='handled')link('手动接管复查',takeoverLink);
  if(task.state==='reviewed'&&task.mode==='simulation')button('转实车复核',()=>post('toVehicle'));
  if(['simulating','paused','arrived'].includes(task.state)&&task.mode==='simulation'){
    const out=document.createElement('p');out.dataset.fieldProgress='';out.textContent='仿真路线 '+Math.round(100*task.progress)+'% · 8 m/s 演示播放';host.append(out);
  }
  if(task.state==='arrived'){
    if(task.mode==='simulation')button('保存仿真现场截图',()=>post('evidence',{jpeg:capture()}));
    else {
      link('打开机载画面拍照',cameraHref(location,target));
      button('关联到点原图',async()=>{
        const {records}=await readJson('/api/mani/records');
        const all=[...records];
        let offset=0;
        for(;;){
          const page=await readJson('/api/mani/records/archive?offset='+offset);
          all.push(...page.records);
          if(!page.hasMore||!page.records.length)break;
          offset+=page.records.length;
        }
        const list=all.filter(r=>r.equipmentId===task.deviceId&&(!r.taskId||r.taskId===task.id)&&
          (!r.alarmId||r.alarmId===alarm.id)&&Date.parse(r.capturedAt)>=Date.parse(task.arrivedAt)&&
          !task.evidence.some(e=>e.sourceId===r.id&&(e.attempt||0)===(task.attempt||0)));
        const d=modal('选择到点原图','<p>'+esc(list.length?'选择本次到点后拍摄的设备原图':'尚无该设备到点后的 MANI 留证')+'</p>');
        for(const row of list){const b=document.createElement('button');b.textContent=stamp(row.capturedAt)+' · '+row.equipmentName;b.onclick=async()=>{try{await post('evidence',{recordId:row.id});d.close()}catch(e){notify(e.message)}};d.querySelector('.field-dialog-body').append(b)}
      });
    }
    button('填写复核意见',async()=>{
      const d=modal('回挂复核结论','<form class="field-form"><label>观察结果<textarea name="note" required maxlength="1000" rows="3"></textarea></label><button>保存到原报警</button><p role="status"></p></form>');
      const f=d.querySelector('form');f.onsubmit=async e=>{e.preventDefault();try{await post('review',{conclusion:f.elements.note.value});d.close()}catch(err){f.querySelector('[role=status]').textContent=err.message}};
    },!task.evidence.some(e=>(e.attempt||0)===(task.attempt||0)&&e.mode===task.mode));
  }
  host.append(timeline(task));
}
export function timeline(task){
  const wrap=document.createElement('div');wrap.className='field-log';
  const events=document.createElement('ol');
  for(const e of task.events){const li=document.createElement('li');li.innerHTML='<time>'+esc(stamp(e.at))+'</time> '+esc(e.message);events.append(li)}
  wrap.append(events);
  for(const e of task.evidence){
    const b=document.createElement('button');b.textContent=(e.label||(e.mode==='simulation'?'仿真截图':'MANI 原图'))+' · '+stamp(e.capturedAt);
    b.onclick=()=>modal(b.textContent,'<img alt="'+esc(b.textContent)+'" src="'+api+'/field/image/'+encodeURIComponent(e.id)+'">');wrap.append(b);
  }
  if(task.conclusion){const p=document.createElement('p');p.textContent='人工复核 · '+task.conclusion;wrap.append(p)}
  return wrap;
}
// Mount inside the native alarm detail and inspection workspace after either is redrawn.
export function bindReviewLists(){
  let busy=false,last='';
  async function refresh(){
    if(busy||document.hidden)return;
    const host=document.querySelector('[data-field-history], [data-field-queue]');
    if(!host)return;
    const alarmId=host.dataset.fieldHistory||'';
    busy=true;
    try{
      const data=await readJson(api+'/field'+(alarmId?'?alarm='+encodeURIComponent(alarmId):''));
      if(!host.isConnected)return;
      const key=data.tasks.map(t=>t.id+'-'+t.version).join('|');
      if(host.dataset.key===key&&last===location.hash)return;
      last=location.hash;host.dataset.key=key;
      host.replaceChildren();
      if(!data.tasks.length){host.hidden=true;return}
      host.hidden=false;
      const title=document.createElement('h3');title.textContent=alarmId?'MANI 现场复核记录':'报警复核任务';host.append(title);
      if(alarmId){host.append(timeline(data.tasks[0]));return}
      for(const t of data.tasks.slice().reverse()){
        const a=document.createElement('a');a.href=incidentHref(t.alarmId);a.textContent=t.alarmId+'　'+t.deviceId+'　'+taskLabels[t.state]+' →';host.append(a);
      }
    }catch{if(host.isConnected&&!host.dataset.key){host.hidden=false;host.textContent='现场复核记录暂不可读'}}finally{busy=false}
  }
  const observer=new MutationObserver(changes=>{
    if(changes.some(c=>[...c.addedNodes].some(n=>n.nodeType===1&&(n.matches('[data-field-history],[data-field-queue]')||n.querySelector('[data-field-history],[data-field-queue]')))))void refresh();
  });
  observer.observe(document.querySelector('#platform'),{subtree:true,childList:true});
  const timer=setInterval(refresh,3500);void refresh();
  return ()=>{observer.disconnect();clearInterval(timer)};
}


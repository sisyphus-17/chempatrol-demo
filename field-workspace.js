import {isLedgerReference} from './equipment-reference.js';
import {processStep,processTours,branchReturn} from './process-stages.js';
import {processLines} from './plant-process-map.js';
import {linkService,portName,serviceLabels} from './equipment-process.js';
import {pumpTrends} from './field-trends.js';
import {currentEnvironment} from './rs485-environment.js';
import {createFieldMap} from './field-map.js';
import {resourceLayers} from './field-resources.js';
import {bindReviewLists,renderTask} from './field-review.js';
import {escapeHtml as esc,incidentHref,navigationService,positionOnPath,readJson,time,modal} from './field-ui.js';

const lineView={SOAP:'soap',BD01:'bd'};
const mainEnd={SOAP:'TK-301',BD01:'BD-E-101'};
const areaViews={A2:'soap',BD01:'bd',A4:'tanks',A5:'tanks',A8:'power'};
const areaUnits={A2:'SOAP',BD01:'BD01'};
const fieldOf=(params)=>params.get('trace')||params.get('incident')||params.get('equipment');
const urlParams=()=>new URLSearchParams(location.hash.split('?')[1]||'');
const encode=encodeURIComponent;
function actionButton(label,fn,className=''){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.className=className;b.onclick=fn;return b;
}
function outgoing(link){return linkService(link)==='process'}
function backLink(hash,label){return '<a data-field-away href="'+esc(hash)+'">'+esc(label)+'</a>'}
export function installFieldWorkspace(api){
  const cockpit=document.querySelector('.cockpit'),viewport=document.querySelector('#viewport'),scene=document.querySelector('.twin-panel');
  const pane=document.createElement('aside');pane.className='field-panel';pane.setAttribute('aria-label','现场工作区');pane.hidden=true;
  document.querySelector('.right-column').append(pane);
  const strip=document.createElement('section');strip.className='field-strip';strip.hidden=true;scene.append(strip);
  const exit=actionButton('返回总览',()=>location.hash='#/dashboard','field-exit');exit.hidden=true;scene.append(exit);
  const releaseLists=bindReviewLists();
  let current=null,epoch=0,generation=0,auto=0,focusTick=0,poll=0,polling=false,notice='';
  let map=null,picking=null,taskData={},nav=null,resources=null,wire=false,mapKey='',taskKey='',resourceKey='',deviceId='',tag='',selectedMetric='',lastTaskRead=0,wayBack=null;
  const areaName=id=>api.data.areas.find(a=>a.id===id)?.name||id;
  const modelFor=id=>api.bindings.get(id)?.modelTag;
  const modelItem=tag=>api.manifest.items.find(r=>r.tag===tag);
  function noticeText(message){notice=message;const output=pane.querySelector('[data-message]');if(output)output.textContent=message;}
  function messageNode(){return '<p class="field-message" role="status" aria-live="polite" data-message>'+esc(notice)+'</p>'}
  function stopAuto(){clearInterval(auto);auto=0;const b=strip.querySelector('[data-play]');if(b)b.textContent='自动讲解'}
  function clear(){
    ++epoch;generation++;stopAuto();clearInterval(poll);poll=0;clearTimeout(focusTick);focusTick=0;
    map?.dispose();map=null;api.production()?.endTrace();if(current)api.clear();
    picking=null;delete viewport.dataset.picking;wire=false;mapKey='';resourceKey='';taskKey='';tag='';deviceId='';selectedMetric='';resources=null;taskData={};nav=null;current=null;notice='';lastTaskRead=0;
    delete pane.dataset.equipmentId;delete pane.dataset.taskId;pane.hidden=strip.hidden=exit.hidden=true;pane.replaceChildren();strip.replaceChildren();cockpit.classList.remove('field-open','field-alert');
  }
  function selectWhenReady(fn){
    clearTimeout(focusTick);const token=epoch;
    function run(){if(token!==epoch||!current)return;if(api.ready()){fn();return}if(window.__cockpit?.failed3d){noticeText('三维模型暂不可用，仍可查看右侧数据');return}focusTick=setTimeout(run,200)}
    run();
  }
  function mount(){
    clear();const params=urlParams();
    if(!/^#\/dashboard(?:\?|$)/.test(location.hash)||!fieldOf(params)){return}
    const line=params.get('trace'),id=params.get('incident'),equipment=params.get('equipment');
    const alarm=id&&api.alarms().find(a=>a.id===id);
    if(line&&!processLines[line]||id&&!alarm||equipment&&!api.data.devices.some(d=>d.id===equipment)){api.notify('未找到当前工艺或事件');return}
    current={line,alarm,equipment,opened:performance.now()};pane.hidden=exit.hidden=false;cockpit.classList.add('field-open');map=createFieldMap(viewport,api);
    if(line){mountTrace(params.get('step'));poll=setInterval(()=>{if(!document.hidden)readings()},950)}
    else {mountIncident(alarm,equipment);poll=setInterval(()=>{if(!document.hidden){readings();if(alarm)void pollReview()}},900)}
  }
  function showHeader(kicker,title,subtitle){
    return '<header class="field-panel-head"><small>'+esc(kicker)+'</small><h2>'+esc(title)+'</h2><p>'+esc(subtitle)+'</p></header>';
  }
  function readings(){
    const dest=pane.querySelector('[data-readings]');if(!dest)return;
    const chart=pane.querySelector('[data-curves]');if(chart?.open)pumpTrends(chart,api.collector);
    const all=api.data.tags.filter(t=>t.deviceId===deviceId),mode=api.collector.view().config?.mode;
    let tags=all;
    if(deviceId==='P-109A')tags=['TE-109A','VT-109A','PT-109','FT-109'].map(id=>all.find(t=>t.tag===id)).filter(Boolean);
    if(deviceId==='R-102')tags=all.filter(t=>['TE-201','TE-202','PT-201'].includes(t.tag));
    if(selectedMetric)tags=tags.filter(t=>t.tag===selectedMetric);
    let html=tags.map(t=>{
      const state=api.collector.point(t.tag),sample=state?.sample;
      const valid=state?.usable&&Number.isFinite(sample?.value);
      const name=t.name.replace(/（模拟）|\(模拟\)/g,'').trim();
      const source=t.simulatedOnly||mode==='simulated'?'仿真采集':mode==='http'?'HTTP 采集通道':'采集通道';
      return '<a data-field-away class="field-reading" data-tone="'+esc(state?.tone||'neutral')+'" href="#/monitor/analysis/'+encode(t.tag)+'"><span>'+esc(name)+'<small>'+esc(t.tag)+'</small></span><strong>'+esc(valid?Number(sample.value.toFixed(2)):'—')+' <small>'+esc(t.unit)+'</small></strong><em>'+esc(source+' · '+(valid?time(sample.observedAt):state?.label||'待接入')+(valid&&['danger','warning'].includes(state.tone)?' · '+state.label:''))+'　趋势 ↗</em></a>';
    }).join('');
    if(deviceId==='R-102'&&(!selectedMetric||selectedMetric==='environment')){
      const env=currentEnvironment(),v=env.reading;
      html+='<div class="field-reading"><span>设备周边环境<small>RS485 环境温湿度</small></span><strong>'+esc(env.online?v.temperatureC.toFixed(1)+' ℃ · '+v.humidityRh.toFixed(1)+' %RH':'—')+'</strong><em>'+esc(env.label+(env.online?' · '+time(v.observedAt):env.lastValid?' · 最后有效 '+time(env.lastValid):' · 暂无有效时间'))+'</em></div>';
    }
    if(!html)html='<p>当前工段暂无已绑定测点</p>';
    if(dest.dataset.html!==html){
      const focus=dest.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
      dest.innerHTML=html;dest.dataset.html=html;
      if(focus)[...dest.querySelectorAll('a')].find(a=>a.getAttribute('href')===focus)?.focus({preventScroll:true});
    }
  }
  function metricTabs(host){
    if(!host||!['P-109A','R-102'].includes(deviceId))return;
    const items=deviceId==='R-102'?[['','全部'],['TE-201','釜体'],['TE-202','夹套'],['environment','周边环境']]:[['','全部'],['TE-109A','电机轴承'],['VT-109A','泵组振动']];
    for(const [id,name] of items){
      const b=actionButton(name,()=>{selectedMetric=id;for(const btn of host.children)btn.setAttribute('aria-pressed',String(btn===b));readings()});
      b.dataset.tag=id;b.setAttribute('aria-pressed',String(id===selectedMetric));host.append(b);
    }
  }
  function mountTrace(first){
    const line=processLines[current.line], tour=processTours[current.line];
    const steps=line.nodes.slice(0,line.nodes.findIndex(n=>n[0]===mainEnd[current.line])+1);
    const labels=new Map(line.nodes.map(n=>[n[0],n[1]]));
    const registry=api.metadata.connections.filter(l=>labels.has(l.source)&&labels.has(l.target));
    let primary, edges=[], mode='equipment', hide=true, areaReady=false;
    const portAt=p=>[p[0],p[2],-p[1]];
    function showView(next,edge=primary){
      mode=edge?next:'equipment';primary=edge;
      pane.querySelectorAll('[data-trace-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.traceMode===mode)));
      pane.querySelectorAll('[data-trace-edge]').forEach(b=>b.setAttribute('aria-pressed',String(mode==='route'&&edges[Number(b.dataset.traceEdge)]===primary)));
      map.clear();
      if(primary?.points?.length){
        if(mode==='route')map.path(primary.points.map(portAt),'process-flow-path '+linkService(primary));
        const c=primary,ends=[[c.source,c.source_port,c.points[0],'起点'],[c.target,c.target_port,c.points.at(-1),'终点']];
        for(const [id,port,pos,role] of ends){
          if(mode!=='route' && id!==tag)continue;
          map.marker((mode==='route'?role+' · '+id+' ':'')+portName(port),portAt(pos),'process-port',()=>{
            stopAuto();if(mode==='route')stage(id,c);else showView('route',c);
          });
        }
      }
      selectWhenReady(()=>{
        if(!areaReady){api.showArea(lineView[current.line],{openRoofs:false});areaReady=true;}
        if(api.selected()?.tag!==tag)api.locate(tag,{openRoofs:false});
        const pose=api.production()?.traceConnections(tag,primary,mode==='route',hide);
        const subtitle=mode==='route'?primary.source+' '+portName(primary.source_port)+' → '+primary.target+' '+portName(primary.target_port):(api.metadata.equipment_names?.[tag]||labels.get(tag));
        api.frameTrace(pose,mode==='route'?labels.get(tag)+' · 连接管线':tag+' · '+labels.get(tag),subtitle);
      });
    }
    function stage(value,edge=null,keepAuto=false){
      if(!labels.has(value))return;
      if(!keepAuto)stopAuto();
      tag=value;selectedMetric='';deviceId=api.bindings.deviceFor(tag)||'';
      const n=steps.findIndex(s=>s[0]===tag),index=tour.indexOf(tag),details=processStep(tag);
      const branch=branchReturn[tag];
      history.replaceState(history.state,'','#/dashboard?trace='+current.line+'&step='+encode(tag));
      edges=registry.filter(l=>l.source===tag||l.target===tag);
      primary=edge||edges.find(l=>l.source===tag&&outgoing(l))||edges.find(l=>l.target===tag&&outgoing(l))||edges.find(l=>l.source===tag)||edges[0];
      const ports=Object.keys(api.metadata.equipment_ports?.[tag]||{});
      const used=new Set(edges.map(c=>c.source===tag?c.source_port:c.target_port));
      pane.innerHTML=showHeader(line.title+' · '+(n>=0?'主线 '+(n+1)+' / '+steps.length:tag==='BD-TK-102'?'密闭排液支线':'配液支线'),labels.get(tag),tag+(deviceId&&deviceId!==tag?'　台账 '+deviceId:''))+
        '<section class="field-block process-explanation"><h3>本段工艺</h3><p>'+esc(details.action)+'</p><dl><dt>来料</dt><dd>'+esc(details.feed)+'</dd><dt>产出</dt><dd>'+esc(details.product)+'</dd></dl></section>'+
        '<section class="field-block"><div class="field-heading"><h3>物料连接</h3><small>模型登记的设计流向</small></div><div class="field-links"></div>'+
        (ports.some(p=>!used.has(p))?'<p class="process-extra-ports">其余登记管口　'+ports.filter(p=>!used.has(p)).map(p=>esc(portName(p))).join('、')+'</p>':'')+'</section>'+
        '<section class="field-block"><h3>设备测点</h3><div class="field-filters" data-metrics></div><div data-readings></div></section>'+
        '<div class="field-actions">'+backLink(api.cutaway(tag),'查看设备剖面 ↗')+(deviceId?backLink('#/device/'+encode(deviceId)+'/overview','设备详情 ↗'):'')+'</div>'+messageNode();
      for(const [i,c] of edges.entries()){
        const inbound=c.target===tag,other=inbound?c.source:c.target,service=linkService(c);
        const row=document.createElement('div');row.className='process-connection';row.dataset.service=service;
        const inspect=actionButton('',()=>{stopAuto();showView('route',c)});inspect.dataset.traceEdge=i;
        inspect.innerHTML='<small>'+esc(serviceLabels[service])+' · '+(inbound?'流入':'流出')+'</small><strong>'+esc(c.source+' '+portName(c.source_port))+' → '+esc(c.target+' '+portName(c.target_port))+'</strong>';
        inspect.title='在三维中查看这段管线';
        const go=actionButton((inbound?'到上游':'到下游')+' ›',()=>stage(other,c));go.dataset.goStep=other;go.setAttribute('aria-label',go.textContent.replace(' ›','')+' '+labels.get(other)+' '+other);
        row.append(inspect,go);pane.querySelector('.field-links').append(row);
      }
      const view=document.createElement('div');view.className='trace-view-tools';
      for(const [key,label] of [['equipment','设备近景'],['route','整段管线']]){
        const b=actionButton(label,()=>{stopAuto();showView(key)});b.dataset.traceMode=key;b.disabled=key==='route'&&!primary;view.append(b);
      }
      const control=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.checked=hide;box.dataset.hideOccluders='';
      box.onchange=()=>{hide=box.checked;api.production()?.traceView?.setClearSight(hide)};
      control.append(box,'隐藏遮挡');view.append(control);pane.querySelector('.process-explanation').append(view);
      metricTabs(pane.querySelector('[data-metrics]'));readings();
      strip.hidden=false;strip.innerHTML='<div class="field-strip-top"><b>'+esc(line.title)+'</b><div class="field-actions"><button data-prev>上一步</button><button data-play>'+(auto?'暂停讲解':'自动讲解')+'</button><button data-next>下一步</button><button data-main>返回主线</button></div></div><div class="field-steps"></div>';
      const stepHost=strip.querySelector('.field-steps');
      for(const id of tour){
        const b=actionButton(labels.get(id),()=>stage(id));b.setAttribute('aria-current',id===tag?'step':'false');b.dataset.step=id;
        if(branchReturn[id]){b.dataset.branch='';b.title=id==='BD-TK-102'?'密闭排液支线':'配液支线';}stepHost.append(b);
      }
      const prev=strip.querySelector('[data-prev]'),next=strip.querySelector('[data-next]');
      prev.disabled=index===0;next.disabled=index===tour.length-1;prev.onclick=()=>stage(tour[index-1]);next.onclick=()=>stage(tour[index+1]);
      const main=strip.querySelector('[data-main]');main.hidden=!branch;main.onclick=()=>stage(branch);
      strip.querySelector('[data-play]').onclick=()=>{
        if(auto){stopAuto();return;}
        if(tour.at(-1)===tag)stage(tour[0]);else showView('equipment');
        auto=setInterval(()=>{
          if(document.hidden||!api.ready())return;
          if(mode==='equipment'&&primary){showView('route');return;}
          const nextIndex=tour.indexOf(tag)+1;
          if(nextIndex<tour.length)stage(tour[nextIndex],null,true);else stopAuto();
        },6000);
        strip.querySelector('[data-play]').textContent='暂停讲解';
      };
      stepHost.querySelector('[aria-current=step]')?.scrollIntoView({block:'nearest',inline:'nearest'});
      showView('equipment');
    }
    current.pickTrace=(hit)=>{
      if(hit?.link && edges.includes(hit.link)){stopAuto();showView('route',hit.link);}
      else if(hit?.tag && labels.has(hit.tag) && hit.tag!==tag)stage(hit.tag);
    };
    stage(labels.has(first)?first:tour[0]);
  }
  function mountIncident(alarm,equipment){
    deviceId=alarm?.deviceId||equipment;pane.dataset.equipmentId=deviceId;
    const bound=modelItem(modelFor(deviceId));
    const reference=bound&&isLedgerReference(bound)?bound:null;
    tag=bound&&!reference?bound.tag:'';
    const device=api.data.devices.find(d=>d.id===deviceId);
    const area=alarm?.areaId||device?.areaId,model=modelItem(tag);
    current.area=area;current.unit=areaUnits[area]||model?.unit;current.tag=tag;
    current.center=model?.center||(area==='A2'?[-101,0,49]:api.areaCenter(areaViews[area]));
    if(alarm)cockpit.classList.add('field-alert');
    pane.innerHTML=showHeader(alarm?'现场处置 · '+alarm.id:'设备测点',device?.name||deviceId||'区域报警',(areaName(area)||'区域待核对')+' · '+(tag?'模型 '+tag:reference?'区域定位 · 安装位置待核实':'区域定位 · 设备待关联'))+
      (alarm?'<nav class="field-section-jumps" aria-label="现场处置分区"><button data-jump="[data-readings]">测点</button><button data-jump="[data-task]">复核任务</button><button data-jump="[data-layers]">应急资源</button></nav>':'')+
      (alarm?'<section class="field-block field-event"><small>'+esc(alarm.type)+'</small><strong>'+esc(alarm.value)+'</strong><p>'+esc(alarm.time+' · '+(api.data.alarms.some(a=>a.id===alarm.id)?'项目样例报警':'事件记录'))+'</p></section>':'')+
      '<section class="field-block"><h3>最新测点</h3><div class="field-filters" data-metrics></div><div data-readings></div></section><div class="field-actions" data-tools></div>'+
      (alarm?'<section class="field-block" data-task>正在读取复核任务…</section><div data-layers></div><a class="field-origin" data-field-away href="#/alarms/'+encode(alarm.id)+'">原报警与工单 ↗</a>':'')+messageNode();
    for(const b of pane.querySelectorAll('[data-jump]'))b.onclick=()=>{const section=pane.querySelector(b.dataset.jump);pane.scrollTo({top:pane.scrollTop+section.getBoundingClientRect().top-pane.getBoundingClientRect().top-42,behavior:'instant'})};
    if(deviceId==='P-109A'){
      const details=document.createElement('details');details.className='field-compare';details.dataset.curves='';details.innerHTML='<summary>温度与振动 · 同时段对照</summary>';
      pane.querySelector('[data-readings]').after(details);details.ontoggle=()=>{if(details.open)pumpTrends(details,api.collector)};
    }
    metricTabs(pane.querySelector('[data-metrics]'));readings();
    const tools=pane.querySelector('[data-tools]');
    function toggleWire(){if(!api.ready())return;
      wire=wire?false:map.wireframe(tag,current.unit);
      if(!wire)map.restore();
      toggle.textContent=wire?'退出透视':'局部透视';toggle.setAttribute('aria-pressed',String(wire));
      if(!wire&&!tag&&!current.unit)noticeText('该区域尚未登记可透视的设备');
    }
    const toggle=actionButton('局部透视',toggleWire);toggle.disabled=!tag&&!current.unit;tools.append(toggle);current.toggleWire=toggleWire;
    if(tag)tools.insertAdjacentHTML('beforeend',backLink(api.cutaway(tag),'查看设备剖面 ↗'));
    if(reference)tools.insertAdjacentHTML('beforeend',backLink('#/device/'+encode(deviceId)+'/cutaway',device?.category==='pump'?'查看泵组示意模型 ↗':'查看设备示意模型 ↗'));
    if(deviceId&&!tag)tools.insertAdjacentHTML('beforeend',backLink('#/bindings/'+encode(deviceId),'核对设备关联 ↗'));
    selectWhenReady(()=>{api.showArea(areaViews[area]||'campus');if(tag)api.locate(tag);rebuildMap()});
    if(tag)tools.append(actionButton('登记测点位置',registerMetric));
    if(!alarm){
      const token=epoch;readJson(navigationService+'/field').then(data=>{if(epoch===token){taskData=data;rebuildMap()}}).catch(()=>noticeText('测点位置登记暂不可读'));return;
    }
    resources=resourceLayers({area,areaName:areaName(area),records:()=>taskData.resources||[],save:items=>command({action:'resources',items,alarmId:alarm.id}),notify:noticeText,pickPosition:fn=>{picking=fn;viewport.dataset.picking='true';noticeText('点击厂图地面选取位置，Esc 取消')},onChange:rebuildMap});
    pane.querySelector('[data-layers]').append(resources.host);void pollReview();
  }
  function registerMetric(initial={}){
    if(!tag)return;
    const options=api.data.tags.filter(t=>t.deviceId===deviceId).map(t=>[t.tag,t.name]);
    if(deviceId==='R-102')options.push(['environment','周边环境温湿度']);
    if(!options.length){noticeText('该设备尚无登记测点');return}
    const d=modal('登记已核实的测点位置','<form class="field-form"><label>设备<input readonly value="'+esc(deviceId+' · '+tag)+'"></label><label>测点<select name="metric">'+options.map(([k,v])=>'<option value="'+esc(k)+'">'+esc(k+' · '+v)+'</option>').join('')+'</select></label><label>安装点模型坐标 X，Y，Z（米）<input name="pos" required placeholder="X, Y, Z"></label><button type="button" data-surface>从三维表面选点</button><button>保存安装位置</button><p role="status"></p></form>');
    const f=d.querySelector('form');if(initial.metric)f.elements.metric.value=initial.metric;
    const old=(taskData.measurements||[]).find(m=>m.tag===f.elements.metric.value&&m.deviceId===deviceId&&m.modelTag===tag);
    f.elements.pos.value=initial.pos||old?.position.join(', ')||'';
    f.elements.metric.onchange=()=>{const p=(taskData.measurements||[]).find(m=>m.tag===f.elements.metric.value&&m.deviceId===deviceId&&m.modelTag===tag);f.elements.pos.value=p?.position.join(', ')||''};
    f.querySelector('[data-surface]').onclick=()=>{const metric=f.elements.metric.value;d.close();picking=pos=>registerMetric({metric,pos:pos.map(v=>v.toFixed(2)).join(', ')});viewport.dataset.picking='surface';noticeText('点选已核实的安装表面，Esc 取消')};
    f.onsubmit=async e=>{e.preventDefault();try{await command({action:'measurement',alarmId:current.alarm?.id,deviceId,modelTag:tag,tag:f.elements.metric.value,position:f.elements.pos.value.split(/[,，\s]+/).map(Number)});d.close()}catch(err){f.querySelector('[role=status]').textContent=err.message}};
  }
  function rebuildMap(){
    if(!map||!current||current.line)return;
    map.clear();const center=current.center;
    if(center){
      const item=modelItem(tag);
      const r=item?[Math.max(2,item.size[0]/2),Math.max(2,item.size[2]/2)]:current.area==='A2'?[33,31]:current.area==='BD01'?[30,18]:null;
      if(r)map.path([[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]].map(([x,z])=>[center[0]+r[0]*x,.65,center[2]+r[1]*z]),current.alarm&&performance.now()-current.opened<2400?'field-boundary field-flash':'field-boundary');
      map.marker((tag||areaName(current.area))+' · '+(current.alarm?'报警':'设备'),[center[0],item?item.bounds[1][1]+1:10,center[2]],'incident',current.toggleWire);
    }
    for(const m of (taskData.measurements||[]).filter(m=>m.modelTag===tag&&m.deviceId===deviceId)){
      const label=m.tag==='environment'?'周边环境':m.tag;
      map.marker(label,m.position,'measurement',()=>{
        selectedMetric=m.tag;for(const b of pane.querySelectorAll('[data-metrics] button'))b.setAttribute('aria-pressed',String(b.dataset.tag===selectedMetric));readings();
      });
    }
    for(const row of resources?.visible()||[]){
      const old=row.kind==='person'&&Date.now()-Date.parse(row.observedAt)>30000;
      map.marker(row.name+(old?' · 最后位置':''),row.position,row.kind,()=>resources.open(row.id));
      if(row.kind==='person'&&row.track.length>1)map.path(row.track.map(p=>p.position),'field-person-route');
    }
    const task=taskData.tasks?.[0];
    if(task?.mode==='simulation'&&task.observation?.route?.length){
      const route=task.observation.route;
      map.path(route.map(p=>[p.x,p.y+.5,p.z]),'field-robot-route');
      map.marker('MANI · 仿真',()=>positionOnPath(route,taskData.tasks?.[0]?.progress||0),'robot',()=>pane.querySelector('[data-task]')?.scrollIntoView({block:'nearest'}));
    }
  }
  function resourceSignature(){
    return JSON.stringify((taskData.resources||[]).filter(r=>r.areaId===current.area).map(r=>[r,['person','camera'].includes(r.kind)&&Date.now()-Date.parse(r.observedAt)>30000]));
  }
  function updateTask(data){
    taskData=data;const alarm=current?.alarm;if(!alarm)return;
    const task=data.tasks?.find(t=>t.alarmId===alarm.id),obs=data.observations?.find(r=>r.deviceId===alarm.deviceId);
    const stateKey=[task?.id,task?.version,obs?.name,nav?.phase,nav?.calibrated,nav?.stale,nav?.mission?.progress?.stage,alarm.state].join('|');
    if(taskKey!==stateKey){pane.dataset.taskId=task?.id||'';taskKey=stateKey;renderTask(pane.querySelector('[data-task]'),{task,observation:obs,navigation:nav,alarm,command,notify:noticeText,capture:api.capture})}
    const pose=pane.querySelector('[data-field-vehicle]');
    if(pose){
      const active=nav?.mission?.id===task?.runId && task?.mode==='vehicle';
      const p=nav?.posePrint;
      pose.textContent=active&&nav.receivedAt?(nav.stale?'最后定位 ':'喷绘位置 ')+(p&&Number.isFinite(p.u)&&Number.isFinite(p.v)?(p.u*nav.calibration.widthM).toFixed(2)+', '+(p.v*nav.calibration.heightM).toFixed(2)+' m · ':'')+time(nav.receivedAt)+(nav.stale?' · 已过期':''):'';
    }
    const out=pane.querySelector('[data-field-progress]');if(out&&task)out.textContent='仿真路线 '+Math.round(task.progress*100)+'% · 8 m/s 演示播放';
    const rk=resourceSignature();
    if(resourceKey!==rk){resourceKey=rk;resources?.draw()}
    const mk=[current.tag,task?.id,task?.version,rk,JSON.stringify(data.measurements)].join('|');if(mapKey!==mk){mapKey=mk;rebuildMap()}
  }
  async function pollReview(){
    if(polling||!current?.alarm)return;const token=epoch,gen=generation,id=current.alarm.id;
    polling=true;
    try{
      const [res,n]=await Promise.all([readJson(navigationService+'/field?alarm='+encode(id)),readJson(navigationService+'/status')]);
      if(token===epoch&&gen===generation){nav=n;lastTaskRead=Date.now();updateTask(res)}
    }catch{if(token===epoch){
      const h=pane.querySelector('[data-task]');if(h){taskKey='';h.textContent='暂时无法读取复核服务'+(lastTaskRead?' · 上次读取 '+time(lastTaskRead):'')}
      const signature=resourceSignature();if(resourceKey!==signature){resourceKey=signature;resources?.draw();rebuildMap()}
    }}
    finally{polling=false}
  }
  async function command(input){
    const token=epoch;generation++;
    try{const data=await readJson(navigationService+'/field',input);if(token===epoch){generation++;updateTask(data);if(!current?.alarm)rebuildMap();noticeText('')}}
    catch(err){if(token===epoch){noticeText(err.message);void pollReview()}throw err}
  }
  let tracePointer=null;
  function pick(e){
    if(!current)return;
    if(picking){
      if(e.target!==viewport.querySelector('canvas'))return;
      const p=viewport.dataset.picking==='surface'?api.surface(e.clientX,e.clientY):api.ground(e.clientX,e.clientY);if(!p){noticeText('请在可见厂区地面上选点');return}
      const fn=picking;picking=null;delete viewport.dataset.picking;noticeText('');fn(p);return;
    }
    const start=tracePointer;tracePointer=null;
    if(current.line && start && e.pointerId===start.id && e.button===0 && Math.hypot(e.clientX-start.x,e.clientY-start.y)<=5 && e.target===viewport.querySelector('canvas')){
      current.pickTrace(api.production()?.traceView?.pick(e.clientX,e.clientY));
    }
  }
  viewport.addEventListener('pointerdown',e=>{tracePointer=current?.line && e.isPrimary && e.button===0 ? {id:e.pointerId,x:e.clientX,y:e.clientY} : null;});
  viewport.addEventListener('pointercancel',()=>{tracePointer=null;});
  viewport.addEventListener('pointerup',pick);
  viewport.addEventListener('pointerdown',e=>{if(picking){e.stopImmediatePropagation();e.preventDefault()}},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&picking){picking=null;delete viewport.dataset.picking;noticeText('已取消选点')}});
  function remember(e){
    if(!current)return;const a=e.target.closest('[data-field-away]');
    if(a){wayBack=location.hash;try{sessionStorage.setItem('chempatrol.field.return',JSON.stringify({from:wayBack,to:a.hash}))}catch{}}
  }
  document.addEventListener('click',remember);
  const back=actionButton('返回现场',()=>{if(wayBack)location.hash=wayBack},'field-return');back.hidden=true;document.body.append(back);
  function route(){
    if(current && /^#\/dashboard(?:\?|$)/.test(location.hash)&&!fieldOf(urlParams()))api.showArea('campus');
    mount();back.hidden=true;
    try{const r=JSON.parse(sessionStorage.getItem('chempatrol.field.return')||'null');
      if(r&&r.to===location.hash&&!current){wayBack=r.from;back.textContent=r.from.includes('trace=')?'返回原工段':'返回现场';back.hidden=false}
      else if(!current && r && r.to!==location.hash)sessionStorage.removeItem('chempatrol.field.return');
    }catch{}
  }
  window.addEventListener('hashchange',route);route();
  window.addEventListener('pagehide',e=>{if(!e.persisted){clear();releaseLists()}});
}


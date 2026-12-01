const labels={auto:'自动发现',manual:'人工拍照',six:'定点六类'}
const review={pending:'待复核',confirmed:'已确认',rejected:'已否决'}
const kind=row=>row.finding?'auto':row.kind==='mani-six-class-photo'?'six':'manual'
const stamp=value=>value?new Date(value).toLocaleString('zh-CN',{hour12:false}):'—'
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text})
export function setupLedger({request,photos,anomalies}){
 const $=id=>document.getElementById(id), panel=$('view-records')
 if(!panel)return
 const fields={source:$('record-source'),status:$('record-status'),scope:$('record-scope'),device:$('record-device'),task:$('record-task')}
 let rows=[],selected='',generation=0,loading=false,open=false,signature='',contextCleared=false
 const visible=()=>!panel.hidden&&!document.hidden
 const current=()=>new URLSearchParams(location.hash.split('?')[1])
 function filters(){
   const p=current(),context=contextCleared?new URLSearchParams():new URLSearchParams(location.search)
   for(const [key,el] of Object.entries(fields)){
     const fallback={source:'all',status:'all',scope:'active',device:context.get('equipmentId')||'',task:context.get('taskId')||context.get('alarmId')||''}[key]
     el.value=p.has(key)?p.get(key):fallback
     if(el.tagName==='SELECT'&&!el.value)el.selectedIndex=0
   }
   selected=p.get('id')||''
 }
 function write(){
   const p=new URLSearchParams()
   for(const [key,el] of Object.entries(fields))if(el.value||(key==='device'||key==='task'))p.set(key,el.value)
   if(selected)p.set('id',selected)
   window.history.replaceState(null,'',location.pathname+location.search+'#/records?'+p)
 }
 function clearDetail(){
   photos.closeRecord();anomalies.closeDetail()
   $('ledger-context').textContent='';$('same-frame').replaceChildren();$('ledger-empty').hidden=false
 }
 function matches(row){
   const type=kind(row),source=fields.source.value,s=fields.status.value,decision=row.review?.status||'pending'
   const includes=(value,values)=>values.join(' ').toLowerCase().includes(value.trim().toLowerCase())
   return (source==='all'||source===type||source==='photos'&&type!=='auto')&&
     (s==='all'||s===decision||s==='reviewed'&&decision!=='pending')&&
     includes(fields.device.value,[row.equipmentId,row.equipmentName,row.robotId])&&includes(fields.task.value,[row.taskId,row.alarmId])
 }
 function select(row){
   clearDetail();selected=row.id;write();$('ledger-empty').hidden=true
   $('ledger-context').textContent=[labels[kind(row)],row.robotId&&'执行车 '+row.robotId,'受检设备 '+row.equipmentId,row.taskId&&'任务 '+row.taskId,row.alarmId&&'报警 '+row.alarmId].filter(Boolean).join(' · ')
   const related=rows.filter(r=>r.id!==row.id&&row.sourceSessionId&&r.sourceSessionId===row.sourceSessionId&&r.sequence===row.sequence&&r.robotId===row.robotId)
   for(const other of related){const b=node('button','同帧 · '+labels[kind(other)]);b.onclick=()=>{fields.source.value='all';fields.status.value='all';fields.task.value='';fields.device.value='';select(other);render()};$('same-frame').append(b)}
   for(const b of $('ledger-list').children)b.setAttribute('aria-pressed',String(b.dataset.id===row.id))
   const archived=fields.scope.value==='archive'
   if(kind(row)==='auto')void anomalies.detail(row.id,archived)
   else void photos.openRecord(row.id,archived)
 }
 function render(){
   const filtered=rows.filter(matches), container=$('ledger-list')
   const focused=container.contains(document.activeElement)?document.activeElement.dataset.id:null
   const buttons=filtered.map((row,idx)=>{
     const b=node('button','');b.type='button';b.className='record-item';b.dataset.id=row.id;b.setAttribute('aria-pressed',String(row.id===selected))
     const seq=row.sequence!=null?' · 帧 '+row.sequence:''
     b.append(node('strong','#'+String(idx+1).padStart(2,'0')+' '+(row.finding?.title||labels[kind(row)])+' · '+(row.equipmentName||row.equipmentId)),node('span',stamp(row.capturedAt)+seq+' · '+labels[kind(row)]+' · '+(review[row.review?.status]||'待复核')))
     b.onclick=()=>select(row);return b
   })
   container.replaceChildren(...(buttons.length?buttons:[node('p','当前筛选条件下没有记录。')]))
   if(focused)buttons.find(b=>b.dataset.id===focused)?.focus({preventScroll:true})
   if(!filtered.length){
     $('ledger-empty').textContent='当前筛选条件下暂无记录。'
     if(selected){selected='';write()}
     clearDetail()
   }else if(!selected||!filtered.some(r=>r.id===selected)){
     select(filtered[0])
   }
 }
 async function archive(path,epoch){
   const records=[];let offset=0
   for(;;){const page=await request(path+'/archive?offset='+offset);records.push(...page.records)
     if(!page.hasMore||!page.records.length||epoch!==generation)break
     offset+=page.records.length
   }
   return records
 }
 async function refresh(force=false){
   if(!visible()||loading&&!force)return
   const epoch=++generation,archived=fields.scope.value==='archive';loading=true
   try{
     const results=await Promise.allSettled([request('/anomalies'),request('/records'),...(archived?[archive('/anomalies',epoch),archive('/records',epoch)]:[])])
     if(epoch!==generation||!visible())return
     const [aa,pp]=results,activeAuto=aa.value?.records,activePhoto=pp.value?.records
     $('total-auto').textContent='自动发现 '+(activeAuto?activeAuto.length+' / 20':'暂不可读')
     $('total-photo').textContent='巡检照片 '+(activePhoto?activePhoto.length+' / '+(pp.value.capacity||20):'暂不可读')
     $('total-pending').textContent='待复核 '+(activeAuto&&activePhoto?[...activeAuto,...activePhoto].filter(r=>r.review?.status==='pending').length:'—')
     const error=results.find(r=>r.status==='rejected')?.reason
     $('ledger-status').textContent=error?'部分记录暂不可读 · '+error.message:activeAuto?.length>=20?'自动异常留证名额已满，已复核的记录可归档。':''
     const next=(archived?[...(results[2].value||[]),...(results[3].value||[])]:[...(activeAuto||[]),...(activePhoto||[])]).sort((a,b)=>String(b.capturedAt).localeCompare(String(a.capturedAt))||a.id.localeCompare(b.id))
     const sig=JSON.stringify(next.map(r=>[r.id,r.review,r.photoStatus,r.boxReview?.revision]))
     if(force||sig!==signature){
       const prevSelected=selected
       rows=next;signature=sig;render()
       const row=selected&&selected===prevSelected&&rows.find(r=>r.id===selected)
       if(row&&$('ledger-empty').hidden===false)select(row)
     }
   }finally{if(epoch===generation)loading=false}
 }
 for(const [key,el] of Object.entries(fields))el.addEventListener(el.tagName==='INPUT'?'input':'change',()=>{
   write();if(key==='scope'){rows=[];selected='';clearDetail();render();void refresh(true)}else render()
 })
 $('record-reset').onclick=()=>{contextCleared=true;for(const el of Object.values(fields))if(el.tagName==='SELECT')el.selectedIndex=0;else el.value='';selected='';clearDetail();write();void refresh(true)}
 $('refresh').onclick=()=>refresh(true)
 function route(){
   const enabled=!panel.hidden
   if(enabled){clearDetail();filters();void refresh(true)}else if(open){generation++;loading=false;clearDetail()}
   open=enabled
 }
 window.addEventListener('hashchange',route)
 document.addEventListener('mani-ledger-change',()=>{if(visible())void refresh(true)})
 document.addEventListener('visibilitychange',()=>{if(visible())void refresh(true)})
 setInterval(()=>{if(visible()&&fields.scope.value==='active')void refresh()},5000)
 route()
}

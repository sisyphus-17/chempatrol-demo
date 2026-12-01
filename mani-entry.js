import {cameraHref} from './mani-link.js'

const fixedPort=Number(location.port||80)
const serviceHost=location.hostname&&location.hostname.includes(':')?`[${location.hostname}]`:(location.hostname||'127.0.0.1')
const fixedService=`http://${serviceHost}:`+(fixedPort<=54863?fixedPort+10672:fixedPort-10672)
const mapService=`http://${serviceHost}:18767`
let cameraState='正在读取',operation='正在读取',polling=false,fleet=null
let receiptKey='',receiptAt=0,receiptBusy=false
const change=(el,text)=>{if(el&&el.textContent!==text)el.textContent=text}
const json=async url=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(2500)});if(!r.ok)throw Error(String(r.status));return r.json()}
const operationPhase={running:'执行中',connecting:'连接中',checking:'检查中',stopping:'正在停车',localizing:'定位中',surveying:'补测中'}
function dashboard(){return !location.pathname.endsWith('/live.html')&&(!location.hash||/^#\/dashboard(?:\?|$)/.test(location.hash))}
function onPlatform(){return !location.pathname.endsWith('/live.html')&&!dashboard()&&!!document.querySelector('#platform:not([hidden]) .p-topbar')}
function install(){
  const home=dashboard(),platform=onPlatform()
  const host=home?document.querySelector('.cockpit > .topbar > .header-right'):platform?document.querySelector('#platform .p-topbar'):null
  for(const group of document.querySelectorAll('.camera-shortcut'))if(group.parentElement!==host)group.remove()
  if(host){
    let group=host.querySelector(':scope > .camera-shortcut')
    if(!group){
      group=document.createElement('div');group.className='camera-shortcut'
      const link=document.createElement('a');link.className='live-entry mani-entry';link.textContent='机载画面'
      const status=document.createElement('span');status.className='camera-status'
      group.append(link,status);host.insertBefore(group,platform?host.querySelector('.p-topbar-right'):host.firstChild)
    }
    const field=document.querySelector('.field-panel:not([hidden])')?.dataset
    const target=home&&field?.equipmentId?{equipmentId:field.equipmentId,taskId:field.taskId||'',robotId:'MANI-01'}:{}
    const href=cameraHref(location,target);const a=group.firstElementChild
    if(a.getAttribute('href')!==href)a.setAttribute('href',href)
    change(group.lastElementChild,cameraState)
  }
  change(document.querySelector('[data-home-camera]'),cameraState)
  change(document.querySelector('[data-home-operation]'),operation)
  const sim=/^#\/twin\/(?:robot|patrol)(?:[/?]|$)/.test(location.hash)
  const catalog=document.getElementById('simulated-fleet')
  if(sim&&!catalog){
    const nav=document.querySelector('.p-section-nav')
    if(nav){
      const box=document.createElement('details');box.id='simulated-fleet'
      const title=document.createElement('summary');title.textContent='车队任务速览'
      box.append(title);nav.append(box)
      box.addEventListener('toggle',async()=>{
        if(!box.open||box.children.length>1)return
        try{
          fleet??=(await json('/assets/project-data.json')).robots
          const list=document.createElement('div');box.append(list)
          for(const robot of fleet){const link=document.createElement('a');link.href='#/inspections/robot/'+encodeURIComponent(robot.id);link.textContent=[robot.id,robot.task.title,robot.status,'电量 '+robot.battery+'%'].join(' · ');list.append(link)}
        }catch{const p=document.createElement('p');p.textContent='车队任务资料暂不可读';box.append(p)}
      })
    }
  }else if(!sim&&catalog)catalog.remove()
  const simTask=sim?new URLSearchParams(location.hash.split('?')[1]).get('taskId'):null
  const simMenu=document.getElementById('simulated-fleet'),oldLink=document.querySelector('.simulation-task-return')
  if(simTask&&simMenu){
    const a=oldLink||document.createElement('a');a.className='simulation-task-return'
    const href='#/inspections/'+encodeURIComponent(simTask);if(a.getAttribute('href')!==href)a.setAttribute('href',href)
    change(a,'返回任务 '+simTask);if(!oldLink)simMenu.before(a)
  }else oldLink?.remove()
  void receipts()
}
async function refresh(){
  if(polling||document.hidden||!dashboard()&&!onPlatform())return
  polling=true
  try{
    const [a,b,c]=await Promise.allSettled([json('/api/mani/status'),json(fixedService+'/state'),json(mapService+'/status')])
    const s=a.value
    cameraState=!s?'状态未知':s.state==='live'?'在线':s.state==='stopped'?'未连接':s.state==='error'?'连接异常':s.gatewayOnline?'等待画面':s.state==='connecting'?'连接中':'离线'
    const fixed=b.value,map=c.value,run=map?.mission
    operation=fixed?.active?'固定路线 · '+(operationPhase[fixed.phase]||'作业中'):['running','stopping'].includes(run?.status)?'实车任务 · '+(run.progress?.stage||'执行中'):!fixed||!map?'部分作业状态暂不可读':'无运行中任务'
    const active=fixed?.active?fixed:run&&['running','stopping'].includes(run.status)?run:null
    if(active?.taskId)operation+=' · '+active.taskId
    install()
  }finally{polling=false}
}
async function receipts(){
  const host=document.querySelector('[data-run-receipts]')
  if(!host||receiptBusy||document.hidden)return
  const id=host.dataset.runReceipts
  if(host.dataset.loaded&&id===receiptKey&&Date.now()-receiptAt<5000)return
  receiptBusy=true
  try{
    const results=await Promise.allSettled([json(fixedService+'/history'),json(mapService+'/history?taskId='+encodeURIComponent(id))])
    if(!host.isConnected)return
    const list=results.flatMap((r,i)=>(r.value?.runs||[]).filter(row=>row.taskId===id).map(row=>({...row,label:i?'地图导航':'固定路线'}))).sort((a,b)=>String(b.completedAt).localeCompare(String(a.completedAt)))
    const title=document.createElement('strong');title.textContent='实车执行回执';const nodes=[title]
    const states={succeeded:'已完成',completed:'已完成',failed:'执行失败',cancelled:'已取消',blocked:'受阻',interrupted:'已中断',stopped:'已停止',ready:'检查就绪',surveyed:'补测完成'}
    for(const row of list){const p=document.createElement('p');p.textContent=[row.label,row.equipmentId,states[row.status]||row.status,new Date(row.completedAt).toLocaleString('zh-CN',{hour12:false})].filter(Boolean).join(' · ');nodes.push(p)}
    if(!list.length){const p=document.createElement('p');p.textContent=results.some(r=>r.status==='rejected')?'部分回执服务暂不可读':'暂无本任务的实车执行回执';nodes.push(p)}
    receiptKey=id;receiptAt=Date.now();host.dataset.loaded='true';host.replaceChildren(...nodes)
  }finally{receiptBusy=false}
}
let queued=false
const installSoon=()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;install()})}}
new MutationObserver(installSoon).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-equipment-id','data-task-id']})
window.addEventListener('hashchange',()=>{installSoon();void refresh()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden){void refresh();void receipts()}})
install();void refresh();setInterval(()=>{void refresh();void receipts()},3500)

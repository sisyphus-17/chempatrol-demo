export function viewFromHash(hash){
 const key=hash.split('?')[0]
 if(['#/records','#/anomalies','#/evidence','#anomaly-title','#history-title'].includes(key))return 'records'
 if(key==='#/replay')return 'replay'
 return key==='#/patrol'?'patrol':'live'
}
export function setupViews(){
 const params=new URLSearchParams(location.search), index=new URL('./index.html',location.href)
 let back=new URL(index), backLabel='← 返回厂区总览'
 if(params.get('equipmentId')){back.hash='#/device/'+encodeURIComponent(params.get('equipmentId'))+'/overview';backLabel='← 返回设备详情'}
 if(params.get('from'))try{
   const url=new URL(params.get('from'),index)
   if(url.origin===index.origin&&[index.pathname,new URL('./live.html',index).pathname].includes(url.pathname)){
     back=url
     if(url.pathname.endsWith('/live.html'))backLabel='← 返回 AI 实时监测'
     else if(url.hash&&url.hash!=='#/dashboard'&&url.hash!=='#')backLabel='← 返回来源页面'
   }
 }catch{}
 for(const a of document.querySelectorAll('#back,.back-link')){
   a.href=back.href
   if(a.classList.contains('back-link'))a.textContent=backLabel
 }
 const heading=document.getElementById('mani-page-title'), regularHeading=heading.parentElement
 const patrolHeading=document.querySelector('[data-patrol-heading]')
 const dock=document.getElementById('camera-dock'), live=document.getElementById('view-live')
 function camera(){live.hidden=document.documentElement.classList.contains("platform-workspace-covered")||!dock.open||!['patrol','live'].includes(document.body.dataset.maniView);if(!live.hidden)window.dispatchEvent(new Event('mani-camera-shown'));else window.dispatchEvent(new Event('mani-manual-release'))}
 dock.addEventListener('toggle',camera)
 window.addEventListener('platform-workspace-visibility',camera)
 function render(focus=false){
   let hash=location.hash
   const aliases={'#/navigation':'patrol','#/tracking':'patrol','#/anomalies':'records?source=auto','#anomaly-title':'records?source=auto','#/evidence':'records?source=photos','#history-title':'records?source=photos','#monitor-title':'live'}
   const [old,params]=hash.split('?');const alias=aliases[old];
   if(alias||!/^#\/(patrol|live|records|replay)(\?|$)/.test(hash)){
     hash='#/'+(alias||'live');if(alias&&params){const [path,defaults]=hash.split('?');const q=new URLSearchParams(defaults);for(const [key,value] of new URLSearchParams(params))q.set(key,value);hash=path+'?'+q}
     history.replaceState(null,'',location.pathname+location.search+hash)
   }
   const name=viewFromHash(hash),records=name==='records',replay=name==='replay'
   const title=records?'巡检记录':replay?'巡检实测回放':name==='live'?'机载画面':'六点巡检工作台'
   document.getElementById('view-replay').hidden=!replay
   for(const link of document.querySelectorAll('[data-console-mode]')){
     if(!records && link.dataset.consoleMode===(replay?'replay':'patrol'))link.setAttribute('aria-current','page')
     else link.removeAttribute('aria-current')
   }
   for(const link of document.querySelectorAll('.mani-section-links a')){
     const href=link.getAttribute('href')
     if((records && href==='#/records')||(!records && href==='#/patrol'))link.setAttribute('aria-current','page')
     else if(href==='#/records'||href==='#/patrol')link.removeAttribute('aria-current')
   }
   const patrolView=document.getElementById('view-patrol')
   patrolView.hidden=records||replay
   document.getElementById('view-records').hidden=!records
   document.body.dataset.maniView=name
   document.title=title+' · MANI 小车 · 化巡智控'
   const headingHost=['patrol','live'].includes(name)?patrolHeading:regularHeading
   if(heading.parentElement!==headingHost)headingHost.prepend(heading)
   heading.firstChild.textContent=title+' '
   document.getElementById('view-description').textContent=records?'查看自动发现、人工拍照和定点六类照片，复核后按来源归档。':replay?'查看保存的车载原图、行进样本和底盘回执。':'在地图上编排点序，跟随车载画面查看最近罐体与抓拍。'
   if(name==='live'){dock.open=true;dock.dataset.autoOpened='true';patrolView.scrollTop=0}
   else if(name==='patrol'&&dock.dataset.autoOpened==='true'){dock.open=false;delete dock.dataset.autoOpened}
   camera()
   if(focus)document.getElementById(records?'view-records':replay?'view-replay':'view-patrol').focus({preventScroll:true})
 }
 render();window.addEventListener('hashchange',()=>render(true))
}
if(typeof document!=='undefined'&&document.querySelector('[data-mani-module]'))setupViews()

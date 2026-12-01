import {inspectionContext,cameraHref} from './mani-link.js';
import {setupLedger} from './mani-ledger.js';
import {setupNativePreview} from './mani-native-preview.js';
import {setupEvidence} from './mani-records.js';
import {connectRobot,reconnectRobot} from './mani-connect.js';
import {setupKeyboard} from './mani-keyboard.js';
import {newState,resetState,freshFrame,acceptFrame,canSave,matchingAnalysis,displayable,noteDisplayed,displayRate,resetFrameRate} from './mani-state.js';
import {PacketDecoder} from './mani-wire.js';
import {setupAnomalies} from './mani-anomalies.js';
import {setupSixClassInspection} from './mani-six-class.js';
const mapDock=document.getElementById('nav-camera-dock')?.shadowRoot;
const surface=mapDock||document,$=id=>surface.getElementById(id),state=newState(),API='/api/mani';
let wanted={},assignment=null;
const sourceLocation=()=>mapDock&&window.parent!==window?window.parent.location:location;
function hasTarget(){return Boolean(wanted.equipmentId||wanted.taskId||wanted.alarmId||wanted.robotId)}
function targetMatches(){return !state.session||!hasTarget()||!!assignment&&(!wanted.robotId||wanted.robotId===assignment.robotId)&&
 (!wanted.equipmentId||wanted.equipmentId===assignment.equipmentId)&&(wanted.taskId||'')===(assignment.taskId||'')&&(wanted.alarmId||'')===(assignment.alarmId||'')}
function captureBody(){return {contextRevision:assignment?.contextRevision||0}}
function showAssignment(){
 const mismatch=!targetMatches(),apply=$('apply-context');
 apply.hidden=!mismatch;apply.disabled=busy||!equipmentReady||Boolean(wanted.robotId&&wanted.robotId!==assignment?.robotId);
 const ctx=hasTarget()?wanted:assignment||{};
 const text=[ctx.robotId||$('robot').value,ctx.equipmentId||$('equipment').value,ctx.taskId&&'任务 '+ctx.taskId,ctx.alarmId&&'报警 '+ctx.alarmId].filter(Boolean);
 $('capture-assignment').textContent=(mismatch?'当前会话 '+[assignment?.equipmentId,assignment?.taskId].filter(Boolean).join(' · ')+'。本次巡检 ':'执行车 / 受检设备　')+text.join(' · ');
}
function savedLink(id){
 const link=$('view-live').querySelector('.capture-history'),ctx=assignment||wanted;
 link.href=mapDock?new URL(cameraHref(sourceLocation(),ctx,'records?id='+encodeURIComponent(id)),sourceLocation().href).href:'#/records?id='+encodeURIComponent(id);
 if(mapDock)link.target='_top';
 link.textContent='查看刚保存的记录';
}
function cameraVisible(){const v=$('view-live');return !!v&&!v.hidden&&Boolean(v.getClientRects().length)&&!document.hidden}
function manualAvailable(){const controller=mapDock?document.getElementById('mani-navigation'):document.querySelector('[data-patrol-view]');
 return cameraVisible()&&targetMatches()&&controller?.dataset.driving==='false'&&!busy;
}
const words={stopped:'未连接',connecting:'正在连接',live:'实时画面',waiting:'等待新帧',offline:'连接中断',error:'连接异常'};
let busy=false,polling=false,saving=false,equipmentReady=false,existingSession='';
let fastURL='',fastBoot='';
let showDetections=true;
let connectionAttempt='',connectEpoch=0,autoConnecting=false;
let fastConnecting=false,fastAbort=null,fastOwner='',fastGeneration=-1;
let previewSession='',previewPolling=false,previewAbort=null,nextPreviewAt=0,pictureError='';
let nextStreamAt=0,streamFailures=0,keepConnected=false,recovering=false,lastLiveAt=0,nextRecoveryAt=0,recoveryFailures=0;
function paintReady(signal){
 return new Promise(resolve=>{
  let id,timer,finished=false;
  const done=()=>{if(finished)return;finished=true;clearTimeout(timer);if(typeof cancelAnimationFrame==='function')cancelAnimationFrame(id);signal.removeEventListener('abort',done);resolve();};
  if(signal.aborted){done();return;}signal.addEventListener('abort',done,{once:true});
  id=requestAnimationFrame(done);timer=setTimeout(done,200);
 });
}
function loadFrame(image,url,signal){
 return new Promise((resolve,reject)=>{
  let timer,finished=false;
  const done=(error)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',aborted);image.onload=image.onerror=null;error?reject(error):resolve();};
  const aborted=()=>{const e=new Error('画面连接已取消');e.name='AbortError';done(e);};
  if(signal.aborted){aborted();return;}signal.addEventListener('abort',aborted,{once:true});
  timer=setTimeout(()=>done(new Error('高速画面解码超时')),1500);
  image.onload=()=>done();image.onerror=()=>done(new Error('高速画面解码失败'));image.src=url;
 });
}
async function renderFast(f,jpeg,session,generation,signal){
 if(document.hidden||!freshFrame(f)||!matchingAnalysis(f)||f.sequence<=state.lastSequence)return;
 const url=URL.createObjectURL(new Blob([jpeg],{type:'image/jpeg'})),image=new Image();let retained=false;
 try{
  await loadFrame(image,url,signal);
  await paintReady(signal);
  if(signal.aborted||document.hidden||state.session!==session||state.generation!==generation||!state.fast||['stopped','error'].includes(state.phase)||!freshFrame(f))return;
  if(image.naturalWidth!==f.displayWidth||image.naturalHeight!==f.displayHeight)throw new Error('显示尺寸不匹配');
  if(fastBoot&&fastBoot!==f.sourceSessionId)throw new Error('相机已重启，请重新连接');
  state.phase='live';if(!acceptFrame(state,session,f))return;
  const old=fastURL;fastURL=url;retained=true;fastBoot=f.sourceSessionId;state.displayed=f;pictureError='';connectedPicture();
  $('image').src=url;$('image').hidden=false;$('empty').hidden=true;if(old)URL.revokeObjectURL(old);
  const now=performance.now();noteDisplayed(state,f.sequence,now);
  $('render-fps').dataset.frames=String(state.renderCount);
  $('render-fps').textContent=displayRate(state,now).toFixed(1)+' 帧/秒';
  $('render-fps').dataset.inferences=String(f.completedInferences);
  $('captured').textContent=date(f.capturedAt);$('sequence').textContent=String(f.sequence);$('size').textContent=`显示 ${f.displayWidth} × ${f.displayHeight} · 原图 ${f.width} × ${f.height}`;
  $('state').textContent='实时画面';$('state').className='badge live';$('connection').textContent='机载 YOLO 分析与画面同步传输';showAnalysis(f);message('error','');controls();
 }finally{if(!retained)URL.revokeObjectURL(url);}
}
async function streamFast(){
 if(document.hidden||performance.now()<nextStreamAt||fastConnecting||!state.session||!state.fast||['stopped','error'].includes(state.phase))return;
 if(fastOwner!==state.session||fastGeneration!==state.generation){clearStreamImage();fastBoot='';fastOwner=state.session;fastGeneration=state.generation;}
 fastConnecting=true;const session=state.session,generation=state.generation,controller=new AbortController();fastAbort=controller;
 const current=()=>state.session===session&&state.generation===generation&&state.fast&&!['stopped','error'].includes(state.phase);let reader,timer,pendingFrame=null,rendering=false,renderError=null;
 const drain=async()=>{rendering=true;try{while(pendingFrame&&current()&&!controller.signal.aborted){const packet=pendingFrame;pendingFrame=null;await renderFast(packet.meta,packet.jpeg,session,generation,controller.signal);if(state.displayed?.sequence===packet.meta.sequence)previewSession='';}}catch(error){if(!controller.signal.aborted){renderError=error;controller.abort();}}finally{rendering=false;}};
 const watchdog=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),8000);};
 try{
  watchdog();const response=await fetch(API+'/stream?sessionId='+encodeURIComponent(session),{cache:'no-store',credentials:'same-origin',signal:controller.signal});
  if(!response.ok){const problem=await response.json();if(response.status===409&&problem.error==='当前会话已有画面窗口。')lastLiveAt=performance.now();throw new Error(problem.error||'高速画面暂不可用');}
  if(response.headers.get('content-type')!=='application/x-mani-frames')throw new Error('高速画面格式无效');
  const decoder=new PacketDecoder();reader=response.body.getReader();
  while(current()&&!controller.signal.aborted){
   const part=await reader.read();if(part.done){decoder.end();break;}watchdog();
   const frames=decoder.push(part.value);
   // If transport catches up in a burst, display the newest complete frame only.
   if(frames.length){pendingFrame=frames[frames.length-1];if(!rendering)void drain();}
  }
 }catch(e){if(current()){previewSession=session;nextStreamAt=performance.now()+Math.min(3000,250*2**Math.min(streamFailures++,4));if(!freshFrame(state.displayed)){state.phase='offline';clear('正在恢复画面连接');pictureError=renderError?.message||(e.name==='AbortError'?'网络暂时波动，正在自动恢复画面。':e.message);message('error',pictureError);}}}
 finally{clearTimeout(timer);pendingFrame=null;controller.abort();if(reader)void reader.cancel().catch(()=>{});if(fastAbort===controller)fastAbort=null;fastConnecting=false;}
}
// Finite responses also work in browsers which buffer a long-lived stream.
// The analyzed metadata and binary image must identify exactly the same frame.
async function previewFast(){
 if(document.hidden||previewPolling||performance.now()<nextPreviewAt||!state.session||!state.fast||['stopped','error'].includes(state.phase))return;
 previewPolling=true;const session=state.session,generation=state.generation,controller=new AbortController();previewAbort=controller;
 const current=()=>state.session===session&&state.generation===generation&&state.fast&&!['stopped','error'].includes(state.phase);
 const timer=setTimeout(()=>controller.abort(),6000);
 try{
  const query='?sessionId='+encodeURIComponent(session),options={cache:'no-store',credentials:'same-origin',signal:controller.signal};
  const [metadata,picture]=await Promise.all([fetch(API+'/frame'+query,options),fetch(API+'/preview'+query,options)]);
  if(!metadata.ok||!picture.ok)throw new Error('正在等待小车最新画面');
  const data=await metadata.json(),f=data.frame;
  if(!current()||document.hidden||!f||!freshFrame(f)||!matchingAnalysis(f))return;
  if(picture.headers.get('content-type')!=='image/jpeg'||picture.headers.get('X-MANI-Source')!==f.sourceSessionId||picture.headers.get('X-MANI-Sequence')!==String(f.sequence)||picture.headers.get('X-MANI-Captured')!==f.capturedAt)return;
  const jpeg=new Uint8Array(await picture.arrayBuffer());
  if(jpeg.length<4||jpeg.length>1024*1024||!current())return;
  await renderFast(f,jpeg,session,generation,controller.signal);
 }catch(e){if(current()&&!document.hidden&&!freshFrame(state.displayed)){pictureError='实时画面尚未恢复，正在重新取图。';message('error',pictureError);}}
 finally{clearTimeout(timer);if(previewAbort===controller)previewAbort=null;previewPolling=false;nextPreviewAt=performance.now()+80;}
}
function clearStreamImage(){if(fastURL){URL.revokeObjectURL(fastURL);fastURL='';}}
function message(id,text){$(id).textContent=text||'';$(id).hidden=!text;}

const classNames={BULGE:'鼓包',CRACK:'裂纹',FROST:'结霜',INDICATOR:'指示灯',CORROSION:'锈蚀',LIQUID_LEAK:'液体泄漏'};
function resultText(a){return a.detections.length?a.detections.length+' 个候选目标：'+a.detections.map(d=>classNames[d.class]+' '+(d.confidence*100).toFixed(0)+'%').join('、'):'未发现候选目标';}
function clearAnalysis(){const svg=$('overlay');svg.replaceChildren();svg.setAttribute('hidden','');$('analysis-mode').textContent=state.research?'研究分析 · 等待有效新帧':'分析未运行';$('analysis-result').textContent='当前没有可显示的分析结果';$('analysis-latency').textContent='单帧分析耗时 —';}
function drawBoxes(svg,f){
 svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${f.width} ${f.height}`);
 const colors={BULGE:'#fbbf24',CRACK:'#ff7f96',FROST:'#67e8f9',INDICATOR:'#86efac',CORROSION:'#fb923c',LIQUID_LEAK:'#c4b5fd'},font=Math.max(24,f.width/40),pad=font*.28,labelHeight=font*1.5;
 const shape=(tag,attributes)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attributes))node.setAttribute(k,String(v));return node;};
 for(const [index,d] of f.analysis.detections.entries()){
  const [x,y,w,h]=d.box.map((v,i)=>v*(i%2?f.height:f.width)),color=colors[d.class];
  const bounds={x,y,width:w,height:h,fill:'none','vector-effect':'non-scaling-stroke'};
  const outline=shape('rect',{...bounds,stroke:'#06121f','stroke-width':5,'stroke-opacity':.8});
  const rect=shape('rect',{...bounds,stroke:color,'stroke-width':3});
  const label=`${index+1} · ${classNames[d.class]} ${(d.confidence*100).toFixed(1)}%`;
  const labelWidth=Math.min(f.width,[...label].reduce((total,c)=>total+(c.charCodeAt(0)>255?font:font*.62),pad*2));
  const lx=Math.max(0,Math.min(x,f.width-labelWidth)),ly=Math.max(0,Math.min(y>=labelHeight+4?y-labelHeight-4:y+4,f.height-labelHeight));
  const background=shape('rect',{x:lx,y:ly,width:labelWidth,height:labelHeight,rx:4,fill:color});
  const text=shape('text',{x:lx+pad,y:ly+font*1.08,fill:'#06121f','font-size':font,'font-weight':'700','font-family':'Microsoft YaHei, sans-serif'});
  text.textContent=label;svg.append(outline,rect,background,text);
 }
}
function showAnalysis(f){
 if(!showDetections){clearAnalysis();$('analysis-mode').textContent='机载画面';$('analysis-result').textContent='识别标记和结果已隐藏';return;}
 if(!matchingAnalysis(f)){clearAnalysis();$('analysis-mode').textContent='仅实时图像 · YOLO 未启用';return;}drawBoxes($('overlay'),f);$('overlay').removeAttribute('hidden');$('analysis-mode').textContent='研究分析运行中 · 小车本地 YOLO / '+(f.analysis.precision||'fp32').toUpperCase();$('analysis-result').textContent=resultText(f.analysis);$('analysis-latency').textContent='单帧分析耗时 '+f.analysis.latencyMs.toFixed(1)+' ms · 与画面第 '+f.sequence+' 帧对应';}

function date(value){const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('zh-CN',{hour12:false}):'—';}
async function request(path,body,timeout=8000){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);try{const r=await fetch(API+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store',signal:controller.signal});const data=await r.json();if(!r.ok)throw new Error(data.error||'请求未完成');return data;}finally{clearTimeout(timer);}}
function connectedPicture(){lastLiveAt=performance.now();streamFailures=0;recoveryFailures=0;if(state.automaticRecovery)message('connect-progress','');if(autoConnecting){autoConnecting=false;$('connection-settings').open=false;$('robot-password').placeholder='本次已登录，可直接连接';$('view-live').focus({preventScroll:true});message('connect-progress','');}}
function syncDisplayOptions(){
 const available=state.session ? state.research : $('research').checked;
 const toggle=$('show-detections');
 toggle.checked=Boolean(available&&showDetections);
 toggle.disabled=!available;
 $('detection-legend').hidden=!toggle.checked;
 $('keyboard-toggle').hidden=Boolean(state.onboard);
}
function controls(){
 syncDisplayOptions();showAssignment();
 const locked=busy||Boolean(state.session)||Boolean(existingSession);
 $('start').disabled=locked||!equipmentReady||!$('equipment').value;
 $('resume').hidden=!existingSession||Boolean(state.session);$('resume').disabled=busy;
 $('stop').disabled=!keepConnected&&!connectionAttempt&&!recovering&&(busy||!state.session&&!existingSession);
 $('stop').textContent=connectionAttempt?'取消连接':'断开相机';$('start').textContent=connectionAttempt?'连接中…':'连接相机';
 for(const id of ['robot-host','robot-password','remember-password','research'])$(id).disabled=locked;
 $('robot').disabled=locked||Boolean(wanted.robotId);$('equipment').disabled=locked||Boolean(wanted.equipmentId);
 $('save').disabled=saving||!canSave(state)||!targetMatches();
}
$('equipment').addEventListener('change',controls);
function clear(text='等待小车画面'){if(state.fast||!state.session||['stopped','error'].includes(state.phase))clearStreamImage();state.displayed=null;resetFrameRate(state);$('render-fps').textContent='—';$('render-fps').dataset.frames='0';clearAnalysis();$('image').hidden=true;$('image').removeAttribute('src');$('empty').hidden=false;$('empty').firstElementChild.textContent=text;for(const id of ['captured','sequence','size'])$(id).textContent='—';controls();}
function status(value){
 if(value.sessionId&&value.sessionId===state.session&&assignment&&assignment.contextRevision!==(value.contextRevision||0)){
   state.generation++;state.displayed=null;resetFrameRate(state);clear('巡检对象已更新，等待新帧');
 }
 if(value.sessionId)assignment={robotId:value.robotId,equipmentId:value.equipmentId,taskId:value.taskId||'',alarmId:value.alarmId||'',contextRevision:value.contextRevision||0};
 else if(value.state==='stopped')assignment=null;
 if(typeof value.onboardRequested==='boolean')state.onboard=value.onboardRequested;
 if(typeof value.onboardSessionFeed==='boolean')state.onboardFeed=value.onboardSessionFeed;
 if(value.state==='stopped'&&!recovering){keepConnected=false;existingSession='';resetState(state);if(fastAbort)fastAbort.abort();}state.phase=value.state;if(['stopped','error'].includes(value.state)){clearStreamImage();pictureError='';}state.research=value.research===true;state.fast=value.fast===true;if(value.state==='live'&&state.fast&&!freshFrame(state.displayed))state.phase='waiting';$('state').textContent=words[state.phase]||'未知';$('state').className='badge '+state.phase;$('connection').textContent=value.gatewayOnline?'机载网关在线 · '+(state.phase==='live'?'相机正在输出真实图像':'等待画面显示新帧'):'机载网关未连接';$('robot-value').textContent=value.robotId||'—';message('error',value.error||pictureError);}
function render(frame,session,generation){const image=new Image();image.onload=()=>{if(!displayable(state,session,generation,frame))return;$('image').src=image.src;$('image').hidden=false;$('empty').hidden=true;state.displayed=frame;connectedPicture();noteDisplayed(state,frame.sequence,performance.now());$('render-fps').textContent=displayRate(state,performance.now()).toFixed(1)+' 帧/秒';$('render-fps').dataset.frames=String(state.renderCount);showAnalysis(frame);$('captured').textContent=date(frame.capturedAt);$('sequence').textContent=String(frame.sequence);$('size').textContent=`${frame.width} × ${frame.height}`;controls();};image.onerror=()=>{if(displayable(state,session,generation,frame))clear('图像解码失败');};image.src='data:image/jpeg;base64,'+frame.jpeg;}
async function poll(){if(state.onboard||!cameraVisible())return;if(state.fast){streamFast();if(previewSession===state.session||!freshFrame(state.displayed)&&performance.now()-lastLiveAt>1500)void previewFast();return;}if(polling||!state.session)return;polling=true;const session=state.session,generation=state.generation;try{const data=await request('/frame?sessionId='+encodeURIComponent(session));if(state.session!==session||state.generation!==generation)return;status(data.status);if(data.status.state!=='live'||!data.frame){clear(words[data.status.state]||'等待新帧');}else if(acceptFrame(state,session,data.frame))render(data.frame,session,generation);if(data.status.state==='stopped'){resetState(state);clear('会话已停止');}}catch(e){if(state.session===session&&state.generation===generation){status({state:'offline',gatewayOnline:false,error:e.message});$('state').textContent='平台连接中断';$('connection').textContent='平台失联，网关与相机状态未知';clear('连接中断，画面已清空');clearStreamImage();}}finally{polling=false;controls();}}
$('connect-form').addEventListener('submit',async e=>{
 e.preventDefault();if(busy||state.session||wanted.equipmentId&&$('equipment').value!==wanted.equipmentId||wanted.robotId&&$('robot').value!==wanted.robotId)return;keepConnected=true;nextRecoveryAt=0;lastLiveAt=performance.now();busy=true;resetState(state);const generation=state.generation,epoch=++connectEpoch;
 message('error','');message('save-message','');message('connect-progress','正在连接小车…');controls();
 const body={taskId:wanted.taskId||'',alarmId:wanted.alarmId||'',host:$('robot-host').value.trim()||'auto',remember:$('remember-password').checked,password:$('robot-password').value,robotId:$('robot').value.trim(),equipmentId:$('equipment').value,research:$('research').checked,onboard:!$('research').checked};
 $('robot-password').value='';
 try{
  const data=await connectRobot({request,body,current:()=>epoch===connectEpoch&&generation===state.generation,
   onAttempt:id=>{connectionAttempt=id;controls();},onProgress:text=>message('connect-progress',text)});
  if(epoch!==connectEpoch||generation!==state.generation)return;
  state.session=data.sessionId;existingSession='';lastLiveAt=performance.now();autoConnecting=true;status(data);clear('已连接小车，正在等待首帧');
  message('connect-progress','连接成功，正在打开实时画面…');await poll();
 }catch(error){
  if(epoch===connectEpoch){keepConnected=false;status({state:'offline',error:error.message});clear('连接未完成，请重试');message('connect-progress','');if(connectionAttempt)await request('/connection/cancel',{attemptId:connectionAttempt}).catch(()=>{});}
 }finally{body.password='';if(epoch===connectEpoch){connectionAttempt='';busy=false;controls();}}
});
$('resume').addEventListener('click',async()=>{if(busy||!existingSession)return;busy=true;controls();try{const data=await request('/status');if(data.sessionId!==existingSession||['stopped','error'].includes(data.state)){existingSession='';throw new Error('原监测已结束，请重新连接。');}resetState(state);state.session=data.sessionId;existingSession='';keepConnected=true;lastLiveAt=performance.now();$('robot').value=data.robotId;$('equipment').value=data.equipmentId;$('research').checked=data.research===true;message('error','');status(data);await poll();}catch(e){message('error',e.message);}finally{busy=false;controls();}});
$('stop').addEventListener('click',async()=>{
 if(busy&&!keepConnected&&!recovering&&!connectionAttempt)return;
 const attemptId=connectionAttempt,id=state.session||existingSession;
 keepConnected=false;recovering=false;connectEpoch++;connectionAttempt='';busy=true;resetState(state);autoConnecting=false;
 if(fastAbort)fastAbort.abort();clear('正在停止监测');message('connect-progress','');controls();
 try{
  const errors=[];
  if(attemptId)try{await request('/connection/cancel',{attemptId});}catch(e){errors.push(e);}
  if(id)try{await request('/stop',{sessionId:id});}catch(e){errors.push(e);}
  if(errors.length)throw errors[0];
  existingSession='';status({state:'stopped'});clear('监测已停止');message('error','');$('connection-settings').open=true;
 }catch(e){existingSession=id;connectionAttempt=attemptId;status({state:'offline'});clear('停止未确认，请重试');message('error','停止尚未确认：'+e.message+'。请再次点击停止。');$('connection-settings').open=true;}finally{busy=false;controls();}
});
async function recoverPicture(){
 if(!keepConnected||!cameraVisible()||!targetMatches()||busy||recovering||document.hidden||state.phase==='error'||performance.now()<nextRecoveryAt||performance.now()-lastLiveAt<10000)return;
 recovering=true;busy=true;const epoch=++connectEpoch,id=state.session;
 if(fastAbort)fastAbort.abort();clear('连接暂时中断，正在自动恢复');message('connect-progress','正在重新确认小车连接…');controls();
 try{
  const body={taskId:assignment?.taskId||wanted.taskId||'',alarmId:assignment?.alarmId||wanted.alarmId||'',host:'auto',password:'',remember:false,robotId:$('robot').value.trim(),equipmentId:$('equipment').value,research:$('research').checked,onboard:!$('research').checked};
  const data=await reconnectRobot({request,sessionId:id,body,current:()=>keepConnected&&epoch===connectEpoch,onAttempt:attempt=>{connectionAttempt=attempt;controls();},onProgress:text=>message('connect-progress',text)});
  if(!keepConnected||epoch!==connectEpoch)return;
  resetState(state);state.automaticRecovery=true;state.session=data.sessionId;existingSession='';lastLiveAt=performance.now();nextStreamAt=0;status(data);clear('连接已恢复，等待最新画面');message('connect-progress','画面恢复中，方向键需重新按下');
 }catch(e){
  if(epoch===connectEpoch){
   if(connectionAttempt)await request('/connection/cancel',{attemptId:connectionAttempt}).catch(()=>{});
   resetState(state);status({state:'offline'});clear('等待小车重新连接');
   if(['authentication','host_key','credentials_required','credential_store','dependencies','token','invalid_input'].includes(e.code)){keepConnected=false;$('connection-settings').open=true;message('error',e.message);message('connect-progress','请检查连接设置后点击连接小车。');}
   else{nextRecoveryAt=performance.now()+Math.min(30000,2000*2**Math.min(recoveryFailures++,4));message('error','小车暂不可达，将自动重试；可点击停止监测取消。');}
  }
 }finally{if(epoch===connectEpoch){recovering=false;connectionAttempt='';busy=false;controls();}}
}
$('save').addEventListener('click',async()=>{if(!canSave(state)||!targetMatches()||saving)return;const frame=state.displayed,id=state.session;saving=true;controls();message('save-message','正在保存…');try{const saved=await request('/save',{sessionId:id,sequence:frame.sequence,...captureBody()});message('save-message','已保存第 '+frame.sequence+' 帧');savedLink(saved.id);await history();}catch(e){message('save-message',e.message);}finally{saving=false;controls();}});
function el(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
const photos=mapDock?null:setupEvidence({request,drawBoxes,resultText});
const history=()=>photos?.history();
window.addEventListener('pagehide',()=>{if(connectionAttempt)navigator.sendBeacon(API+'/connection/cancel',new Blob([JSON.stringify({attemptId:connectionAttempt})],{type:'application/json'}));if(fastAbort)fastAbort.abort();if(previewAbort)previewAbort.abort();keepConnected=false;connectEpoch++;});
window.addEventListener('pageshow',event=>{if(event.persisted){keepConnected=Boolean(state.session);lastLiveAt=performance.now();nextStreamAt=0;}});
setInterval(()=>{if(state.onboard)return;if(fastAbort&&(!cameraVisible()||!state.session||state.generation!==fastGeneration||['stopped','error'].includes(state.phase)))fastAbort.abort();if(state.displayed&&!freshFrame(state.displayed)){clear('画面已过期，等待新帧');$('state').textContent='等待新帧';}if(state.displayed)$('render-fps').textContent=displayRate(state,performance.now()).toFixed(1)+' 帧/秒';poll();},40);
function setupCameraDisplay(){
  const research=$('research'),toggle=$('show-detections');
  if(new URLSearchParams(location.search).get('camera')==='original'){
    research.checked=false;
    showDetections=false;
  }
  research.addEventListener('change',()=>{
    showDetections=research.checked;
    syncDisplayOptions();
  });
  toggle.addEventListener('change',()=>{
    showDetections=toggle.checked;
    syncDisplayOptions();
    if(state.displayed&&freshFrame(state.displayed))showAnalysis(state.displayed);
    else clearAnalysis();
  });
  syncDisplayOptions();
  setupNativePreview({
    image:$('image'),empty:$('empty'),fps:$('render-fps'),dimensions:$('size'),
    getSession:()=>state.onboard && cameraVisible() && !['stopped','error'].includes(state.phase) ? state.session : '',
    getUrl:id=>API+(state.onboardFeed?'/onboard/feed':'/preview-stream')+'?sessionId='+encodeURIComponent(id),
    onFrame:(meta,id)=>{
      if(!state.onboard||state.session!==id)return;
      state.phase='live';
      state.displayed={...meta,sourceType:'MANI_RGB'};
      connectedPicture();
      $('captured').textContent=date(meta.capturedAt);
      $('sequence').textContent=String(meta.sequence);
      $('state').textContent=words.live;
      $('state').className='badge live';
      $('analysis-mode').textContent='机载原画';
      $('analysis-result').textContent=state.onboardFeed&&meta.policyReady!==true?'训练规则暂不可用':
        meta.trainingMatch===true?'与训练原图匹配':'当前仅采集原画';
      controls();
    },
    onEmpty:()=>{
      if(!state.onboard)return;
      state.displayed=null;
      $('captured').textContent=$('sequence').textContent='—';
      clearAnalysis();
      controls();
    }
  });
}

async function main(){
 setupCameraDisplay();
 try{
  const connection=await request('/connection/info');
  $('robot-host').value='';
  $('robot-host').placeholder='留空自动发现（上次 '+connection.host+'）';
  $('robot-password').placeholder=connection.credentialAvailable?'本机已记住，可直接连接':connection.loginAvailable?'本次已登录，可直接连接':'首次填写 robot 账户密码';
  const r=await fetch('/assets/project-data.json',{cache:'no-store'});
  if(!r.ok)throw new Error('平台设备列表加载失败');
  const data=await r.json();
  $('equipment').replaceChildren();
  for(const device of data.devices){
   const option=el('option',device.id+' · '+device.name);
   option.value=device.id;
   $('equipment').append(option);
  }
  wanted=inspectionContext(sourceLocation());
  if(wanted.alarmId&&(!wanted.equipmentId||!wanted.taskId)){
    const navHost=location.hostname&&location.hostname.includes(':')?`[${location.hostname}]`:(location.hostname||'127.0.0.1');
    try{const r=await fetch(`http://${navHost}:18767/field?alarm=`+encodeURIComponent(wanted.alarmId),{cache:'no-store',signal:AbortSignal.timeout(3000)});
      if(r.ok){const task=(await r.json()).tasks?.find(t=>t.alarmId===wanted.alarmId);if(task)wanted={...wanted,equipmentId:task.deviceId,taskId:task.id}}
    }catch{}
  }
  const desired=wanted.equipmentId||'';
  if(wanted.robotId)$('robot').value=wanted.robotId;
  if(!desired)$('equipment').prepend(Object.assign(document.createElement('option'),{value:'',textContent:'请选择受检设备'}));
  $('equipment').value=data.devices.some(d=>d.id===desired)?desired:'';
  equipmentReady=data.devices.length>0&&(!desired||$('equipment').value===desired);
  if(desired&&!equipmentReady)message('error','受检设备 '+desired+' 未在设备台账中登记，请从设备页重新选择。');
  const active=await request('/status');
  if(active.sessionId&&!['stopped','error'].includes(active.state)){
   resetState(state);
   state.session=active.sessionId;
   existingSession='';
   keepConnected=true;
   lastLiveAt=performance.now();
   $('robot').value=wanted.robotId||active.robotId;
   $('equipment').value=wanted.equipmentId||active.equipmentId;
   $('research').checked=active.research===true;
   status(active);
   await poll();
  }else $('connection-settings').open=false;
  controls();
 }catch(error){message('error',error.message);}
 await history();
}
let cameraStarted=false;
function startVisibleCamera(){
 if(cameraStarted||!cameraVisible())return;
 cameraStarted=true;void main();
}
document.getElementById('camera-dock')?.addEventListener('toggle',startVisibleCamera);
window.addEventListener('mani-camera-shown',startVisibleCamera);
startVisibleCamera();
const anomalies=setupAnomalies({request,getState:()=>state,drawBoxes,targetMatches,$});
if(photos)setupLedger({request,photos,anomalies});
setupSixClassInspection({request,getState:()=>state,resultText,history,savedLink,$,targetMatches,captureBody,cameraVisible});
$('apply-context').addEventListener('click',async()=>{
 if(busy||!assignment||!state.session||!(wanted.equipmentId||assignment.equipmentId))return;
 busy=true;controls();
 try{
  const result=await request('/context',{sessionId:state.session,robotId:wanted.robotId||assignment.robotId,equipmentId:wanted.equipmentId||assignment.equipmentId,taskId:wanted.taskId||'',alarmId:wanted.alarmId||'',...captureBody()});
  status(result);clear('已切换巡检对象，等待新帧');message('error','');
 }catch(e){message('error',e.message)}finally{busy=false;controls()}
});

setInterval(async()=>{if(!cameraVisible()||(!state.fast&&!state.onboard)||!state.session||polling)return;const id=state.session,generation=state.generation;polling=true;try{const value=await request('/status?sessionId='+encodeURIComponent(id));if(state.session===id&&state.generation===generation&&value.sessionId===id){status(value);if(['stopped','error'].includes(value.state)){if(fastAbort)fastAbort.abort();clear(words[value.state]);}}}catch(e){message('error',e.message);}finally{polling=false;}},1000);

setInterval(()=>{void recoverPicture();},1000);
window.addEventListener('focus',()=>{lastLiveAt=performance.now();nextStreamAt=0;});
document.addEventListener?.('visibilitychange',()=>{if(document.hidden){if(fastAbort)fastAbort.abort();if(previewAbort)previewAbort.abort();}else{nextStreamAt=0;nextPreviewAt=0;lastLiveAt=performance.now();void poll();}});
setupKeyboard({getState:()=>state,surface,manualAvailable});

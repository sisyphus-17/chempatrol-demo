import {KeyboardPolicy,arrowBits} from './mani-keyboard-policy.js';

export function setupKeyboard({getState,surface=document,manualAvailable=()=>location.hash==='#/live'}) {
 const policy=new KeyboardPolicy(),clientId=crypto.randomUUID(),$=id=>surface.getElementById(id);
 policy.pause();
 const reasons={feedback_stale:'底盘反馈未就绪',driver_disconnected:'底盘驱动未连接',nonexclusive:'底盘连接未就绪或存在其他控制器',topology_stale:'底盘状态超时',watchdog_disconnected:'停车保护未就绪',watchdog_fault:'停车保护已触发，需重新连接',input_stale:'正在建立控制连接',slow_cycle:'控制响应超时'};
 let sentControl=false,sequence=0,challenge='',ready=false,busy=false,lastResponse=0,session='',generation=0,controller=null,lastReason='',lastMask=0,ending=false,wakeTimer=null;
 const formFocused=()=>Boolean((surface.activeElement||document.activeElement)?.closest('dialog[open],input,textarea,select,[contenteditable=""],[contenteditable="true"],[role="textbox"]'));
 const allowed=()=>{
  const s=getState(),last=s.renderTimes.at(-1);
  return !s.onboard&&document.hasFocus()&&!document.hidden&&manualAvailable()&&!formFocused()&&s.session&&s.phase==='live'&&s.displayed&&Number.isFinite(last)&&performance.now()-last<800&&!$('connection-settings').open;
 };
 function paint(text){
  $('keyboard-state').textContent=text;$('keyboard-state').dataset.ready=String(ready&&allowed()&&!policy.paused);
  $('keyboard-toggle').textContent=policy.paused?'手动接管':'结束手动接管';
  $('keyboard-toggle').setAttribute?.('aria-pressed',String(!policy.paused));
  for(const key of surface.querySelectorAll('[data-arrow]'))key.classList.toggle('pressed',Boolean(policy.mask()&arrowBits[key.dataset.arrow]));
 }
 function release(keepReady=false){
  clearTimeout(wakeTimer);wakeTimer=null;
  generation++;challenge='';if(!keepReady){ready=false;policy.update(false);}lastMask=0;
  if(controller)controller.abort();
  if(!session||!sentControl)return;
  sentControl=false;
  const body=JSON.stringify({sessionId:session,clientId,sequence:++sequence});
  fetch('/api/mani/control/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
 }
 function suspend(){policy.pause();policy.resetKeys();release();paint(policy.paused?'键盘操控已暂停':'方向键已暂停 · 返回实时画面后可用');}
 async function tick(){
  if(ending)return;
  const s=getState();
  const controlSession=s.onboard?'':s.session;
  if(session!==controlSession){release();session=controlSession;sequence=0;generation++;if(session){if(s.automaticRecovery){policy.resetKeys();policy.update(false);}else {policy.beginSession();policy.pause();}}}
  const available=allowed();
  if(!policy.paused&&!manualAvailable())suspend();
  if(!available||policy.paused){
   if(ready||lastMask||challenge)release();
   policy.update(false);paint(policy.paused?'键盘操控已暂停':!s.session||s.phase!=='live'?'方向键待连接小车画面':formFocused()?'正在操作页面控件 · 方向键已暂停':$('connection-settings').open?'正在配置连接 · 方向键已暂停':'方向键待命 · 点击实时画面后使用');
   return;
  }
  if(lastResponse&&performance.now()-lastResponse>200){ready=false;policy.update(false);challenge='';}
  policy.update(ready);
  if(busy)return;
  clearTimeout(wakeTimer);wakeTimer=null;
  busy=true;const mine=generation,sid=session,mask=challenge?policy.mask():0,seq=++sequence,start=performance.now();
  controller=new AbortController();const abort=controller,timer=setTimeout(()=>abort.abort(),250);
  try{
   sentControl=true;
   const response=await fetch('/api/mani/control/drive',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal:abort.signal,
    body:JSON.stringify({sessionId:sid,clientId,sequence:seq,key:mask,challenge,frameSequence:s.displayed.sequence})});
   const result=await response.json();if(mine!==generation||sid!==session)return;
   if(!response.ok)throw new Error(result.error||'控制连接中断');
   if(performance.now()-start>=200)throw new Error('控制延迟超时，请松开方向键');
   challenge=result.challenge;ready=result.ready===true;lastResponse=performance.now();lastMask=mask;
   policy.update(ready&&allowed());lastReason=ready?'':reasons[result.reason]||'控制连接准备中';
   paint(ready?(policy.held.size&&!policy.accepted.size?'连接已恢复，请松开方向键后重新按下':'方向键已就绪 · 松键停车'):lastReason);
   $('keyboard-speed').textContent=`前后 ${Number(result.linear||0).toFixed(2)} m/s · 转向 ${Number(result.angular||0).toFixed(2)} rad/s`;
  }catch(e){if(mine===generation){release();lastReason=e.name==='AbortError'?'控制连接超时，请松开方向键':e.message;paint(lastReason);}}
  finally{clearTimeout(timer);if(controller===abort)controller=null;busy=false;if(mine===generation&&!ending&&allowed()&&!policy.paused)wakeTimer=setTimeout(tick,Math.max(0,50-(performance.now()-start)));}
 }
 document.addEventListener('keydown',event=>{
  if(!event.isTrusted||event.isComposing)return;
  if(arrowBits[event.code]){
   if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey){suspend();return;}
   const active=allowed()&&!policy.paused;
   policy.update(active&&ready&&performance.now()-lastResponse<=200);
   policy.keyDown(event.code,event.repeat);
   if(active){event.preventDefault();paint(ready?'方向键控制中 · 松键停车':lastReason||'底盘控制连接中');tick();}
  }else if((event.code==='Space'||event.code==='Escape')&&!formFocused()&&manualAvailable()&&!policy.paused){
   event.preventDefault();policy.pause();suspend();
  }
 });
 document.addEventListener('keyup',event=>{
  if(!arrowBits[event.code])return;
  const had=policy.mask();policy.keyUp(event.code);
  if(had){event.preventDefault();if(!policy.mask())release(true);tick();}
 });
 $('keyboard-toggle').addEventListener('click',()=>{
  if(policy.paused){if(!allowed()){paint('请先连接相机、结束自动作业并收起连接设置');return;}if(!policy.resume()){paint('请先松开所有方向键');return;}lastReason='';}
  else policy.pause();
  release();tick();
 });
 window.addEventListener('blur',suspend);
 window.addEventListener('mani-manual-release',suspend);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();});
 window.addEventListener('hashchange',suspend);
 document.addEventListener('focusin',()=>{if(formFocused())suspend();});
 $('connection-settings').addEventListener('toggle',()=>{if($('connection-settings').open)suspend();});
 window.addEventListener('pagehide',()=>{ending=true;policy.pause();release();});
 window.addEventListener('pageshow',event=>{if(event.persisted){ending=false;policy.resetKeys();release();tick();}});
 setInterval(tick,50);tick();
 return {policy};
}

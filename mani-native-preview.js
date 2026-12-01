import {PacketDecoder} from './mani-wire.js';

const fresh = meta => {
  const time = Date.parse(meta.capturedAt);
  return Number.isFinite(time) && Date.now()-time < 4000 && time-Date.now() < 1000;
};

export function setupNativePreview({image, empty, fps, dimensions, getSession, onFrame, onEmpty,
  getUrl=owner=>'/api/mani/preview-stream?sessionId='+encodeURIComponent(owner)}) {
  let connection, session='', displayed=null, pending=null, drawing=false, displayUrl='';
  const queue=[];
  // About 0.23 s of unique originals absorbs ordinary WLAN bursts.
  const playoutInterval=1000/29.4;
  let playout, nextTick=0;
  let count=0, times=[], lastRender=0, lastSequence=0;
  const clearImage=()=>{
    const ownsImage=Boolean(displayUrl && image.getAttribute('src')===displayUrl);
    if(displayUrl)URL.revokeObjectURL(displayUrl);
    displayUrl='';displayed=null;pending=null;count=0;times=[];
    clearTimeout(playout);playout=undefined;queue.length=0;
    if(!ownsImage&&!getSession())return;
    image.hidden=true;image.removeAttribute('src');empty.hidden=false;
    fps.textContent='—';fps.dataset.frames='0';dimensions.textContent='—';
    onEmpty?.();
  };
  const paint=async()=>{
    if(drawing)return;
    drawing=true;
    try{
      while(pending){
        const packet=pending;pending=null;
        const {meta,jpeg,owner}=packet;
        const url=URL.createObjectURL(new Blob([jpeg],{type:'image/jpeg'}));
        let accepted=false;
        try{
          const decoded=new Image();decoded.src=url;await decoded.decode();
          if(session!==owner||getSession()!==owner||meta.sequence<=lastSequence||!fresh(meta)||decoded.naturalWidth!==meta.width||decoded.naturalHeight!==meta.height)continue;
          if(displayUrl)URL.revokeObjectURL(displayUrl);
          displayUrl=url;accepted=true;image.src=url;image.hidden=false;empty.hidden=true;
          lastSequence=meta.sequence;displayed=meta;
          const now=performance.now();lastRender=now;count++;
          times=times.filter(t=>t>=now-5000);times.push(now);
          if(times.length>1)fps.textContent=((times.length-1)*1000/(now-times[0])).toFixed(1)+' 帧/秒';
          fps.dataset.frames=String(count);fps.dataset.sequence=String(meta.sequence);
          fps.dataset.motion=meta.forward===true?'forward':meta.motion||'unknown';
          dimensions.textContent=`${meta.width} × ${meta.height}`;
          onFrame?.(meta,owner);
        }catch{/* skip unreadable input and keep the latest frame */}
        finally{if(!accepted)URL.revokeObjectURL(url);}
      }
    }finally{drawing=false;}
  };
  const playNext=()=>{
    playout=undefined;
    if(!queue.length)return;
    const packet=queue.shift();
    pending=packet;
    void paint();
    const now=performance.now();
    nextTick+=playoutInterval;
    if(nextTick<now-playoutInterval)nextTick=now+playoutInterval;
    playout=setTimeout(playNext,Math.max(0,nextTick-now));
  };
  const queueFrame=packet=>{
    queue.push(packet);
    if(queue.length>14)queue.shift();
    if(playout===undefined&&queue.length>=8){
      nextTick=performance.now();
      playout=setTimeout(playNext,0);
    }
  };
  const stream=async owner=>{
    const controller=new AbortController();connection=controller;
    let reader;
    try{
      const response=await fetch(getUrl(owner),{cache:'no-store',signal:controller.signal});
      if(!response.ok||response.headers.get('Content-Type')!=='application/x-mani-frames'||!response.body)return;
      reader=response.body.getReader();
      const decoder=new PacketDecoder(2*1024*1024);
      while(!controller.signal.aborted){
        const {value,done}=await reader.read();if(done||controller.signal.aborted||getSession()!==owner)break;
        for(const {meta,jpeg} of decoder.push(value)){
          if(!Number.isSafeInteger(meta.sequence)||meta.sequence<=lastSequence||!fresh(meta))continue;
          if(meta.targetFps===30)queueFrame({meta,jpeg,owner});
          else pending={meta,jpeg,owner};
        }
        void paint();
      }
    }catch{/* retry on the next session tick */}
    finally{if(reader)void reader.cancel().catch(()=>{});if(connection===controller)connection=null;}
  };
  setInterval(()=>{
    const wanted=getSession();
    if(wanted!==session){connection?.abort();connection=null;session=wanted;lastSequence=0;clearImage();}
    if(displayed&&(!fresh(displayed)||performance.now()-lastRender>=4000))clearImage();
    if(session&&!connection)void stream(session);
  },250);
  window.addEventListener('pagehide',()=>{session='';connection?.abort();connection=null;clearImage();});
}

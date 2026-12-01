export function setupAnomalies({request,getState,drawBoxes,targetMatches=()=>true,$=id=>document.getElementById(id)}){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const reviewNames={pending:'待人工复核',confirmed:'人工已确认',rejected:'人工已否决'};
 let polling=false,changing=false,lastRevision=-1,detailGeneration=0;
 const changed=()=>document.dispatchEvent(new Event('mani-ledger-change'));
 function closeDetail(){detailGeneration++;$('anomaly-detail').hidden=true;$('anomaly-detail').replaceChildren()}
 const message=(id,text)=>{$(id).textContent=text||'';$(id).hidden=!text;};
 const date=value=>new Date(value).toLocaleString('zh-CN',{hour12:false});
 async function detail(id,archived=false){const generation=++detailGeneration;try{const r=await request((archived?'/anomalies/archive/':'/anomalies/')+encodeURIComponent(id));if(generation!==detailGeneration)return;const host=$('anomaly-detail');host.replaceChildren();host.hidden=false;
  host.append(el('h3',r.finding.title),el('p',r.finding.summary));const preview=el('div');preview.className='record-image';const img=el('img');img.alt='疑似异常触发帧原图';img.src='data:image/jpeg;base64,'+r.jpeg;preview.append(img);const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('aria-hidden','true');drawBoxes(svg,r);preview.append(svg);host.append(preview);
  host.append(el('p',r.equipmentName+' · '+date(r.capturedAt)+' · 原图帧 '+r.sequence));
  for(const [title,items] of [['检测依据',r.finding.basis],['核查建议',r.finding.checks]]){host.append(el('h4',title));const ul=el('ul');for(const text of items)ul.append(el('li',text));host.append(ul);}
  const limit=el('p',r.finding.limitation);limit.className='help';host.append(limit);
  if(archived){
   host.append(el('p',reviewNames[r.review.status]+(r.review.note?' · '+r.review.note:'')));
   const items=el('ul');
   for(const review of r.reviewHistory) items.append(el('li',date(review.reviewedAt)+' · '+reviewNames[review.status]+(review.note?' · '+review.note:'')));
   host.append(el('h4','复核历史'),items);
   return;
  }
  const label=el('label','人工复核结论'),select=el('select');select.id='anomaly-review-state';label.htmlFor=select.id;
  for(const [value,text] of Object.entries(reviewNames)){const option=el('option',text);option.value=value;select.append(option);}select.value=r.review.status;
  const noteLabel=el('label','异常复核说明'),note=el('textarea');note.id='anomaly-review-note';noteLabel.htmlFor=note.id;note.maxLength=1000;note.value=r.review.note;
  const save=el('button','保存异常复核'),result=el('p'),audit=el('p','已保留 '+r.reviewHistory.length+' 条复核历史');save.type='button';result.setAttribute('role','status');
  const archive=el('button','归档已复核记录');archive.type='button';archive.disabled=r.review.status==='pending';
  archive.addEventListener('click',async()=>{
   archive.disabled=true;
   try{
    await request('/anomalies/'+encodeURIComponent(id)+'/archive',{});
    if(generation===detailGeneration)closeDetail();
    changed();await poll();
   }catch(e){result.textContent=e.message;archive.disabled=false;}
  });
  save.addEventListener('click',async()=>{save.disabled=true;result.textContent='正在保存复核…';try{const updated=await request('/anomalies/'+encodeURIComponent(id)+'/review',{status:select.value,note:note.value.trim()});result.textContent='异常复核已保存';archive.disabled=updated.review.status==='pending';audit.textContent='已保留 '+updated.reviewHistory.length+' 条复核历史';changed();}catch(e){result.textContent=e.message;}finally{save.disabled=false;}});
  host.append(label,select,noteLabel,note,save,archive,result,audit);
 }catch(e){if(generation===detailGeneration)message('history-error',e.message);}}
 function syncQuotaNotice(savedCount){
  const dockSummary=document.querySelector('#camera-dock > summary');
  if(dockSummary){
    let badge=dockSummary.querySelector('.quota-badge');
    if(savedCount>=20){
      if(!badge){badge=document.createElement('span');badge.className='quota-badge';badge.style.cssText='margin-left:8px;padding:1px 7px;border-radius:999px;font-size:11px;background:rgba(251,113,133,.18);color:#fda4af;border:1px solid rgba(251,113,133,.4)';dockSummary.append(badge);}
      badge.textContent='异常账本已满 (20/20)';
    }else if(badge)badge.remove();
  }
  const navRecords=document.querySelector('.mani-section-links a[href="#/records"]');
  if(navRecords){
    let pill=navRecords.querySelector('.quota-pill');
    if(savedCount>=20){
      if(!pill){pill=document.createElement('span');pill.className='quota-pill';pill.style.cssText='margin-left:6px;padding:0 6px;border-radius:999px;font-size:10px;background:rgba(251,113,133,.22);color:#fda4af;vertical-align:middle';navRecords.append(pill);}
      pill.textContent='已满 20/20';
      navRecords.title='自动异常留证账本已满（20/20），请复核并归档记录后继续自动留证';
    }else if(pill){pill.remove();navRecords.removeAttribute('title');}
  }
 }
 async function poll(){
  const hashKey=location.hash.split('?')[0];
  if(polling||document.hidden||hashKey==='#/replay'||hashKey==='#/records')return;
  polling=true;const before=getState(),session=before.session,generation=before.generation;
  try{const value=await request('/anomalies/status'),state=getState();if(state.session!==session||state.generation!==generation)return;if(state.session&&value.sessionId!==state.session){$('anomaly-state').textContent='监测会话已失效，请重新连接小车';$('anomaly-enabled').checked=false;$('anomaly-enabled').disabled=true;$('anomaly-progress').textContent='当前会话未在分析';return;}
   if(!changing){$('anomaly-enabled').checked=value.enabled===true;$('anomaly-enabled').disabled=!state.session||!targetMatches()||!state.research||['stopped','error'].includes(state.phase);}
   const text=value.state+(value.pending?` · ${value.pending} 项正在留证`:'');if($('anomaly-state').textContent!==text)$('anomaly-state').textContent=text;
   $('anomaly-progress').textContent='本次检查 '+(value.processedFrames||0)+' 帧 · '+(value.running?value.candidateRegions||0:0)+' 处候选'+((value.skippedCaptures||value.failedCaptures)?' · 留证未成功 '+((value.skippedCaptures||0)+(value.failedCaptures||0))+' 次':'');$('anomaly-count').textContent='已存 '+value.savedCount+' / 20 条 · 剩余 '+Math.max(0,20-value.savedCount)+' 条';message('anomaly-error',value.error||(value.savedCount>=20?'异常账本已满。复核并归档记录后可继续自动留证。':''));syncQuotaNotice(value.savedCount||0);
   if(value.revision!==lastRevision){lastRevision=value.revision;changed()}
  }catch(e){$('anomaly-state').textContent='异常分析连接中断';$('anomaly-enabled').disabled=true;message('anomaly-error',e.message);}finally{polling=false;}
 }
 $('anomaly-enabled').addEventListener('change',async()=>{if(changing)return;const s=getState();if(!s.session||!targetMatches())return;changing=true;$('anomaly-enabled').disabled=true;try{await request('/anomalies/settings',{sessionId:s.session,enabled:$('anomaly-enabled').checked});}catch(e){message('anomaly-error',e.message);}finally{changing=false;poll();}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
 window.addEventListener('hashchange',()=>{void poll();});
 setInterval(poll,1000);poll();return {poll,closeDetail,detail};
}

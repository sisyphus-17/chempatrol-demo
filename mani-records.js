import {matchingAnalysis} from './mani-state.js';
import {showBoxReview} from './mani-box-review.js';

const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const button=(text,action)=>{const node=el('button',text);node.type='button';node.addEventListener('click',action);return node;};
const names={pending:'待人工复核',confirmed:'人工已确认',rejected:'人工已否决'};
const date=value=>new Date(value).toLocaleString('zh-CN',{hour12:false});

export function setupEvidence({request,drawBoxes,resultText}) {
  const $=id=>document.getElementById(id);
  const host=$('record'),error=$('history-error');
  const changed=()=>document.dispatchEvent(new Event('mani-ledger-change'));
  let recordVersion=0,timer;
  const alert=text=>{error.textContent=text;error.hidden=!text;};
  function closeRecord(){
    recordVersion++;
    clearTimeout(timer);
    alert('');host.hidden=true;
    host.replaceChildren();
  }

  async function openRecord(id,fromArchive=false){
    alert('');
    const generation=++recordVersion;
    clearTimeout(timer);
    const path='/records/'+(fromArchive?'archive/':'')+encodeURIComponent(id);
    try {
      const record=await request(path);
      if(generation!==recordVersion)return;
      const photo=record.kind==='mani-six-class-photo';
      const hasAnalysis=matchingAnalysis(record);
      host.replaceChildren(el('h3',photo?'六类巡检照片':'证据详情'));
      host.hidden=false;
      const figure=el('div');figure.className='record-image';
      const image=el('img');image.alt='MANI 巡检原图';image.src='data:image/jpeg;base64,'+record.jpeg;
      figure.append(image);
      if(hasAnalysis){
        const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');
        overlay.setAttribute('aria-hidden','true');drawBoxes(overlay,record);figure.append(overlay);
        host.append(el('p',resultText(record.analysis)+' · '+Math.round(record.analysis.latencyMs)+' ms'));
      }
      const download=el('a','下载原图');
      download.href=image.src;download.download=record.id+'.jpg';
      host.append(figure,download,el('p',record.equipmentName+' · '+record.robotId),
        el('p','采集 '+date(record.capturedAt)+' · 帧 '+record.sequence),
        el('p','来源 MANI RGB · '+record.sourceSessionId));
      if(photo&&hasAnalysis){
        host.append(el('p','模型 SHA-256 '+record.analysis.modelSha256));
        showBoxReview({host,figure,record,request,path,readOnly:fromArchive});
      }
      if(photo&&!hasAnalysis){
        const state=el('p',record.analysisRunning?'原图已保存 · 正在识别':record.photoError||'原图已保存 · 等待识别');
        state.setAttribute('role','status');host.append(state);
        if(record.analysisRunning){
          const check=async()=>{
            try{
              const current=await request(path+'/status');
              if(generation!==recordVersion)return;
              if(current.analysisRunning)timer=setTimeout(check,900);
              else{await openRecord(id);changed();}
            }catch(e){if(generation===recordVersion)state.textContent=e.message;}
          };
          timer=setTimeout(check,900);
          return;
        }
        if(!fromArchive){
          const retry=button('用这张原图重试识别',async()=>{
            retry.disabled=true;
            try{await request(path+'/retry-analysis',{});if(generation===recordVersion)await openRecord(id);}
            catch(e){state.textContent=e.message;retry.disabled=false;}
          });
          host.append(retry);
        }
      }
      showReview(record,path,fromArchive,generation);
    }catch(e){if(generation===recordVersion)alert(e.message);}
  }

  function showReview(record,path,readOnly,generation){
    host.append(el('h4','整张照片复核'));
    const audit=el('p','复核历史 '+record.reviewHistory.length+' 条');
    if(readOnly){
      host.append(el('p',names[record.review.status]+(record.review.note?' · '+record.review.note:'')),audit);
      const entries=el('ul');
      for(const entry of record.reviewHistory)
        entries.append(el('li',date(entry.reviewedAt)+' · '+names[entry.status]+(entry.note?' · '+entry.note:'')));
      host.append(entries);
      return;
    }
    const label=el('label','整图复核状态'),select=el('select');
    label.htmlFor=select.id='review-status';
    for(const [value,text] of Object.entries(names)){const option=el('option',text);option.value=value;select.append(option);}
    select.value=record.review.status;
    const noteLabel=el('label','复核意见'),note=el('textarea');
    noteLabel.htmlFor=note.id='review-note';note.maxLength=1000;note.value=record.review.note;
    const status=el('p');status.setAttribute('role','status');
    const archive=button('归档已复核照片',async()=>{
      archive.disabled=true;
      try{
        await request(path+'/archive',{});
        if(generation===recordVersion)closeRecord();
        changed();
      }catch(e){status.textContent=e.message;archive.disabled=false;}
    });
    archive.disabled=record.review.status==='pending';
    const save=button('保存整图复核',async()=>{
      save.disabled=true;archive.disabled=true;
      try{
        const updated=await request(path+'/review',{status:select.value,note:note.value.trim()});
        record.review=updated.review;
        status.textContent='整图复核已保存';
        audit.textContent='复核历史 '+updated.reviewHistory.length+' 条';
        changed();
      }catch(e){status.textContent=e.message;}
      finally{save.disabled=false;archive.disabled=record.review.status==='pending';}
    });
    const actions=el('div');actions.className='capture';actions.append(save,archive);
    host.append(label,select,noteLabel,note,actions,status,audit);
  }

  return {history:changed,openRecord,closeRecord};
}

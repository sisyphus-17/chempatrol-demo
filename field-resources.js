import {escapeHtml as esc, modal, stamp} from './field-ui.js';
const kinds={camera:'视频监控',fire:'消防设施',person:'人员定位'};
const stale=row=>Date.now()-Date.parse(row.observedAt)>30000;
const cameraState=row=>!row.observedAt||!row.status||row.status==='unknown'?'在线状态待接入':Date.now()-Date.parse(row.observedAt)>30000?'状态已过期':row.status==='online'?'在线':'离线';
export function resourceLayers({area,areaName,records,save,pickPosition,notify,onChange}){
  const enabled=new Set(Object.keys(kinds));
  const host=document.createElement('section');host.className='field-block field-resources';
  let rows=[];
  function draw(){
    rows=records().filter(r=>r.areaId===area);
    host.innerHTML='<div class="field-heading"><h3>现场资源</h3><button data-add>登记点位</button></div><div class="field-filters">'+
      Object.entries(kinds).map(([key,title])=>'<button data-kind="'+key+'" aria-pressed="'+enabled.has(key)+'">'+title+' '+rows.filter(r=>r.kind===key).length+'</button>').join('')+
      '</div><div class="field-resource-list"></div>';
    const list=host.querySelector('.field-resource-list');
    for(const r of rows.filter(r=>enabled.has(r.kind))){
      const b=document.createElement('button');b.textContent=r.name+' · '+(r.kind==='person'?(stale(r)?'最后上报 ':'位置更新 ')+stamp(r.observedAt):r.kind==='fire'?r.status:cameraState(r));b.onclick=()=>open(r.id);list.append(b);
    }
    if(!list.children.length)list.textContent='该区域暂无已登记的所选点位';
    for(const b of host.querySelectorAll('[data-kind]'))b.onclick=()=>{const k=b.dataset.kind;enabled.has(k)?enabled.delete(k):enabled.add(k);draw();onChange()};
    host.querySelector('[data-add]').onclick=()=>register();
  }
  function open(id){
    const r=rows.find(v=>v.id===id);if(!r)return;
    const dialog=modal(r.name,'<p>'+esc(kinds[r.kind]+' · '+areaName+' · '+r.id)+'</p><div class="field-resource-info"></div>');
    const box=dialog.querySelector('.field-resource-info');
    if(r.kind==='camera'){
      box.innerHTML='<p>朝向／覆盖范围　'+esc(r.direction)+'</p><p data-video-state>'+esc(cameraState(r)+(r.observedAt?' · '+stamp(r.observedAt):''))+'</p><a target="_blank" rel="noopener noreferrer" href="'+esc(r.url)+'">打开监控画面 ↗</a>';
      if(/\.(mjpg|mjpeg|jpg|jpeg)(?:[?#]|$)/i.test(r.url)){const img=new Image();img.alt='摄像头画面';img.onload=()=>box.querySelector('[data-video-state]').textContent='当前预览已收到画面';img.onerror=()=>box.querySelector('[data-video-state]').textContent='当前预览读取失败';img.src=r.url;box.append(img)}
      if(/\.(mp4|webm)(?:[?#]|$)/i.test(r.url)){const video=document.createElement('video');video.controls=true;video.onloadeddata=()=>box.querySelector('[data-video-state]').textContent='当前预览已收到画面';video.onerror=()=>box.querySelector('[data-video-state]').textContent='当前预览读取失败';video.src=r.url;box.append(video)}
    }else if(r.kind==='fire'){
      box.innerHTML='<dl><dt>设施类型</dt><dd>'+esc(r.type)+'</dd><dt>登记状态</dt><dd>'+esc(r.status)+'</dd><dt>最近检查</dt><dd>'+esc(r.inspectedOn)+'</dd></dl>';
    }else{
      box.innerHTML='<p>'+esc((stale(r)?'位置已过期，最后上报 ':'位置更新时间 ')+stamp(r.observedAt))+'</p><h3>最近定位记录</h3><ol>'+r.track.slice(-10).reverse().map(p=>'<li>'+esc(stamp(p.at)+' · '+p.position.map(n=>n.toFixed(1)).join(', ')+' m')+'</li>').join('')+'</ol>';
    }
  }
  function register(initial={}){
    const d=modal('登记现场点位','<form class="field-form"><label>资源类型<select name="kind"><option value="camera">视频监控</option><option value="fire">消防设施</option><option value="person">人员定位</option></select></label><div class="field-pair"><label>编号<input name="id" maxlength="80" required></label><label>名称<input name="name" maxlength="100" required></label></div><label>区域<input readonly value="'+esc(areaName)+'"></label><label>模型坐标 X，Y，Z（米，Y 为高度）<input name="coords" placeholder="X, Y, Z" required></label><button type="button" data-pick>从厂图选取地面位置</button><div data-extra></div><p role="status"></p><div class="field-actions"><button type="submit">保存点位</button><label class="field-file">导入点位 JSON<input type="file" accept=".json,application/json"></label></div></form>');
    const f=d.querySelector('form'),status=f.querySelector('[role=status]');
    function extra(){
      f.querySelector('[data-extra]').innerHTML=({
        camera:'<label>视频地址<input type="url" name="url" required placeholder="http(s)://"></label><label>朝向／覆盖设备<input name="direction" required></label><div class="field-pair"><label>状态<select name="status"><option value="unknown">待接入</option><option value="online">在线</option><option value="offline">离线</option></select></label><label>状态核验时间<input type="datetime-local" step="1" name="observedAt"></label></div>',
        fire:'<label>设施类型<input name="type" required></label><div class="field-pair"><label>登记状态<input name="status" required></label><label>最近检查<input type="date" name="inspectedOn" required></label></div>',
        person:'<label>定位上报时间<input type="datetime-local" step="1" name="observedAt" required></label>'
      })[f.elements.kind.value];
    }
    if(initial.kind)f.elements.kind.value=initial.kind;extra();
    for(const [name,val] of Object.entries(initial))if(f.elements[name]&&name!=='kind')f.elements[name].value=val;
    f.elements.kind.onchange=extra;
    f.querySelector('[data-pick]').onclick=()=>{
      const values=Object.fromEntries(new FormData(f));d.close();
      pickPosition(pos=>register({...values,coords:pos.map(v=>v.toFixed(2)).join(', ')}));
    };
    async function submit(items){
      try{await save(items);d.close();notify('已更新现场资源')}catch(e){status.textContent=e.message}
    }
    f.onsubmit=e=>{e.preventDefault();const item=Object.fromEntries(new FormData(f));
      item.position=item.coords.split(/[,，\s]+/).map(Number);item.areaId=area;delete item.coords;
      if(item.observedAt){const at=Date.parse(item.observedAt);if(!Number.isFinite(at)){status.textContent='请核对上报时间';return}item.observedAt=new Date(at).toISOString()}
      void submit([item]);
    };
    f.querySelector('[type=file]').onchange=async e=>{try{const items=JSON.parse(await e.target.files[0].text());await submit(Array.isArray(items)?items:[items])}catch(error){status.textContent=error.message}};
  }
  draw();
  return {host,draw,open,visible:()=>rows.filter(r=>enabled.has(r.kind))};
}


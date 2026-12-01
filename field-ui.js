const serviceHost=(typeof location!=='undefined'&&location.hostname)?(location.hostname.includes(':')?`[${location.hostname}]`:location.hostname):'127.0.0.1';
export const navigationService=`http://${serviceHost}:18767`;
export const escapeHtml = value => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const time = value => {
  if(!value)return '—';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?String(value):date.toLocaleTimeString('zh-CN',{hour12:false});
};
export const stamp = value => value?new Date(value).toLocaleString('zh-CN',{hour12:false}):'—';
export const incidentHref = id => '#/dashboard?incident='+encodeURIComponent(id);
export async function readJson(url,input) {
  const options={cache:'no-store',signal:AbortSignal.timeout(9000)};
  if(input!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  const response=await fetch(url,options);
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'请求失败 '+response.status);
  return data;
}
export function modal(title, markup) {
  const opener=document.activeElement, dialog=document.createElement('dialog');
  dialog.className='field-dialog';dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<header><h2>'+escapeHtml(title)+'</h2><button type="button" data-dismiss aria-label="关闭">关闭</button></header><div class="field-dialog-body">'+markup+'</div>';
  document.body.append(dialog);
  dialog.querySelector('[data-dismiss]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus({preventScroll:true})},{once:true});
  dialog.showModal();return dialog;
}
export function positionOnPath(route,fraction) {
  const lengths=route.slice(1).map((p,i)=>Math.hypot(p.x-route[i].x,p.z-route[i].z));
  let remaining=Math.max(0,Math.min(1,fraction))*lengths.reduce((a,b)=>a+b,0);
  for(const [i,length] of lengths.entries()){
    if(remaining<=length && length){const a=route[i],b=route[i+1],f=remaining/length;return [a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,a.z+(b.z-a.z)*f]}
    remaining-=length;
  }
  const p=route.at(-1);return [p.x,p.y,p.z];
}


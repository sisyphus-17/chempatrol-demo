import {escapeHtml as esc,time} from './field-ui.js';
// Both plots share the actual observation-time axis. Each measurement retains its own unit and scale.
export function pumpTrends(host,collector){
  if(!host)return;
  const series=[['TE-109A','电机轴承温度','℃','#f0ad76'],['VT-109A','泵组振动','mm/s','#78cfc2']];
  const end=Date.now(),start=end-60000;
  const gap=Math.max(3500,(collector.view().config?.interval||1000)*2.5);
  const rows=series.map(([id,label,unit,color])=>{
    const points=collector.history(id).filter(p=>p.at>=start&&p.at<=end);
    const good=points.filter(p=>p.quality==='good'&&Number.isFinite(p.value));
    if(!good.length)return '<div><span>'+label+'</span><small>暂无有效样本</small></div>';
    const low=Math.min(...good.map(p=>p.value)),high=Math.max(...good.map(p=>p.value));
    const span=Math.max(high-low,unit==='℃'?.5:.05);
    let path='',previous=0;
    for(const p of points){
      if(p.quality!=='good'||!Number.isFinite(p.value)){previous=0;continue}
      const x=(p.at-start)/60000*260,y=29-(p.value-(low+high-span)/2)/span*25;
      path+=(previous && p.at-previous<gap?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)+' ';
      previous=p.at;
    }
    return '<div><span>'+label+'</span><small>'+esc(low.toFixed(2)+'–'+high.toFixed(2)+' '+unit)+'</small><svg viewBox="0 0 260 34" role="img" aria-label="'+label+'最近一分钟趋势"><path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="1.7"/></svg></div>';
  });
  host.innerHTML='<summary>温度与振动 · 同时段对照</summary><section class="field-curves">'+rows.join('')+'<footer><time>'+time(start)+'</time><time>'+time(end)+'</time></footer></section>';
}


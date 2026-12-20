const fields=['equipmentId','robotId','taskId','alarmId']
export function inspectionContext(source=location){
  const query=new URLSearchParams(source.search||'')
  const hash=(source.hash||'').split('?')
  const route=new URLSearchParams(hash[1])
  const context={}
  for(const key of fields){
    const value=route.get(key)||query.get(key)
    if(value)context[key]=value
  }
  const device=/^#\/device\/([^/]+)/.exec(hash[0])
  if(device)try{context.equipmentId=decodeURIComponent(device[1])}catch{}
  const alarm=route.get('fieldReview')||route.get('incident')
  if(alarm)context.alarmId=alarm
  if(route.get('equipment'))context.equipmentId=route.get('equipment')
  return context
}
export function retiredInspectionHref(source=location){
  const params=new URLSearchParams(inspectionContext(source))
  return './mani.html'+(params.size?'?'+params:'')+'#/patrol'
}
export function cameraHref(source=location,overrides={},view='live'){
  const context={...inspectionContext(source),...overrides}
  const params=new URLSearchParams()
  for(const key of fields)if(context[key])params.set(key,context[key])
  if(overrides.takeover==='1'||overrides.takeover===true)params.set('takeover','1')
  const page=(source.pathname||'').endsWith('/live.html')?'live.html':'index.html'
  if((source.pathname||'').endsWith('/mani.html')){
    const back=new URLSearchParams(source.search).get('from')
    if(back)params.set('from',back)
  }else if((source.pathname||'').endsWith('/tank-camera.html')){
    params.set('from','index.html#/inspections')
  }else params.set('from',page+(source.search||'')+(source.hash||''))
  return './mani.html'+(params.size?'?'+params:'')+'#/'+view
}

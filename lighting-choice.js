// A same-origin model iframe and the dashboard share a reversible preview.
function hostWindow(){
  try { if(window.top.location.origin===location.origin)return window.top; } catch {}
  return window;
}
export const lightingHost=hostWindow();
export function lightingPreview(){
  const mode=new URL(lightingHost.location.href).searchParams.get("lighting");
  return mode==="night" || mode==="day" ? mode : null;
}
export function setLightingPreview(mode){
  const url=new URL(lightingHost.location.href);
  if(mode)url.searchParams.set("lighting",mode);
  else url.searchParams.delete("lighting");
  lightingHost.history.replaceState(lightingHost.history.state,"",url);
  lightingHost.dispatchEvent(new Event("plant-night-preview-change"));
}

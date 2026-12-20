import {baseOverview,baseReference,baseViews,baseZones} from "./district/base-layout.js";
import {applyTourFrame,openingViews} from "./district/tour.js";
import {lightingPreview,setLightingPreview} from "../lighting-choice.js";
import {browsingArea} from "./framing.js";

// Only an explicit lighting preset has a matching fixed photograph.
const cover=window.frameElement?.parentElement?.querySelector(".model-browser-loading");
const requested=new URLSearchParams(location.search).get("view");
const mode=lightingPreview();
if(cover && mode && openingViews.includes(requested)){
  const still=new URL("../assets/xigu-previews/"+mode+"-"+requested+".webp",import.meta.url);
  cover.style.setProperty("--xigu-view",'url("'+still.href+'")');
  cover.querySelector("span").textContent="西固炼化  /  "+baseViews[requested].name;
  cover.classList.add("xigu-opening");
}

const core={key:"campus", name:"双产线核心区", at:[0,36,0]};
const destinations=[baseOverview,core,...baseZones];
const tour=["refineryBase",...openingViews,"recoveryDeck","towerLights","litPanorama","aromaticSky","crudeFarm","refining","westDeck","aromatics","ethylene","polymers","chemicals","utilities","waterReuse","research","baseLogistics","lightFarm","sphereDeck","northRail","rail"];
const landmarks=["crudeFarm","ethylene","refining","polymers","lightFarm","campus","waterReuse","baseLogistics","rail","northRail"];

export function mountBaseExplorer(api,bar,label) {
  const get=id=>document.getElementById(id);
  const button=document.createElement("button");
  button.id="base-overview";button.type="button";
  bar.insertBefore(button,label);
  const night=document.createElement("button");
  night.id="base-night";night.type="button";night.textContent="炼化夜景";
  night.title="从西区灯海开始巡览，可在天气栏恢复实时光照";
  bar.insertBefore(night,label);
  const dock=document.createElement("section");
  dock.id="base-explorer";dock.hidden=true;
  dock.setAttribute("aria-label","炼化基地导览");
  dock.innerHTML=`
    <div class="base-stop">
      <span>西固示意</span>
      <select id="base-zone" aria-label="切换基地分区">${destinations.map(v=>`<option value="${v.key}">${v.name}</option>`).join("")}</select>
      <p id="base-note"></p>
    </div>
    <div class="base-trip">
      <button id="base-previous" title="上一站" aria-label="上一站">‹</button>
      <button id="base-tour" aria-pressed="false" title="镜头随巡览移动，拖动画面即可停止">自动巡览</button>
      <button id="base-next" title="下一站" aria-label="下一站">›</button>
    </div>
    <button id="base-present" title="仅显示三维画面，左右方向键换镜头，空格开始或停止巡览，Esc 退出">纯景全屏</button>
    <button id="base-labels" aria-pressed="true">区名</button>
    <details id="base-reference"><summary>对标规模</summary>
      <article>
        <h3>镇海炼化 · 公开数据</h3>
        <dl>${baseReference.metrics.map(([label,val])=>`<div><dt>${label}</dt><dd>${val}</dd></div>`).join("")}</dl>
        <p>按兰州西固河谷场景扩建，原厂坐标不变。以上指标仅作规模参考，不计入本厂产能和监测数据。</p>
        <a href="${baseReference.source}" target="_blank" rel="noopener noreferrer">镇海炼化企业简介 ↗</a>
      </article>
    </details>`;
  const pins=document.createElement("div");
  pins.id="base-pins";pins.hidden=true;
  document.body.append(dock,pins);
  const select=get("base-zone"), play=get("base-tour"),labels=get("base-labels"),reference=get("base-reference");
  const points=landmarks.map(key=>{
    const item=destinations.find(v=>v.key===key);
    const pin=document.createElement("button");
    pin.type="button";pin.textContent=item.name;pin.dataset.zone=key;
    pin.onclick=()=>navigate(key);
    pins.append(pin);
    return {pin,world:api.camera.position.clone().fromArray(item.pin??item.at)};
  });
  const pos=api.camera.position.clone();
  let frame=0,timer=0,motion=0,activeKey="",showNames=true;
  function project(){
    frame=0;
    if(pins.hidden)return;
    const area=browsingArea(),right=area.left+area.width,bottom=area.top+area.height-40;
    const used=[];
    api.camera.updateMatrixWorld();
    for(const {pin,world} of points){
      pos.copy(world).project(api.camera);
      const x=Math.round((pos.x+1)*innerWidth/2), y=Math.round((1-pos.y)*innerHeight/2);
      const show=pos.z>=-1 && pos.z<=1 && x>area.left+56 && x<right-56 && y>area.top+42 && y<bottom &&
        !used.some(p=>Math.abs(p.x-x)<104&&Math.abs(p.y-y)<38);
      pin.hidden=!show;
      if(!show)continue;
      pin.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,calc(-100% - 14px))`;
      used.push({x,y});
    }
  }
  function schedule(){
    if(!pins.hidden&&!frame)frame=requestAnimationFrame(project);
  }
  function stop(){
    clearTimeout(timer);timer=0;
    cancelAnimationFrame(motion);motion=0;
    play.textContent="自动巡览";play.setAttribute("aria-pressed","false");
  }
  function step(dir){
    return tour[(tour.indexOf(api.currentView)+dir+tour.length)%tour.length];
  }
  function startShot(duration){
    const key=api.currentView;
    timer=setTimeout(next,duration);
    if(!openingViews.includes(key))return;
    const start=performance.now();
    function move(now){
      const time=Math.min(1,Math.max(0,(now-start)/duration));
      applyTourFrame(api,key,time);
      if(time<1)motion=requestAnimationFrame(move);
    }
    motion=requestAnimationFrame(move);
  }
  function next(){
    cancelAnimationFrame(motion);
    if(document.hidden){timer=setTimeout(next,7000);return;}
    navigate(step(1),true);
    startShot(7000);
  }
  function navigate(key,playing=false){
    if(!playing)stop();
    reference.open=false;
    if(document.body.dataset.browseMode!=="scene")bar.querySelector('[data-browser-mode="scene"]').click();
    if(!document.body.classList.contains("browser-collapsed"))get("browser-collapse").click();
    activeKey=key;
    // Interpolating between distant decks crosses towers and ground level.
    api.setView(key,openingViews.includes(key)||openingViews.includes(api.currentView));
    refresh();
  }
  function refresh(){
    const key=api.currentView,active=document.body.dataset.browseMode==="scene" && Object.hasOwn(baseViews,key);
    if(!active || key!==activeKey)stop();
    activeKey=key;
    const overview=key===baseOverview.key;
    button.textContent=overview?"双产线核心区":"基地全景";
    button.setAttribute("aria-pressed",String(active));
    dock.hidden=!active;
    document.body.classList.toggle("base-browsing",active);
    labels.hidden=!overview;
    pins.hidden=!active||!overview||!showNames;
    if(active){
      select.value=key;
      get("base-note").textContent=destinations.find(item=>item.key===key).note;
      schedule();
    }else reference.open=false;
  }
  function outside(e){
    if(!reference.contains(e.target))reference.open=false;
    if(e.target.closest("#browser-directory,#browser-modebar,.ai-map-editor,#ai-map-editor"))stop();
  }
  const present=get("base-present"),canvas=api.renderer.domElement;
  present.hidden=!document.fullscreenEnabled;
  present.onclick=async()=>{
    try {
      await canvas.requestFullscreen();
      present.textContent="纯景全屏";
    } catch {
      present.textContent="全屏受限";
    }
  };
  function keydown(e){
    if(e.key==="Escape"){
      reference.open=false;
      stop();
      if(document.fullscreenElement===canvas)document.exitFullscreen();
      return;
    }
    if(document.fullscreenElement!==canvas)return;
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
      e.preventDefault();
      navigate(step(e.key==="ArrowLeft"?-1:1));
    }else if(e.code==="Space"&&!e.repeat){
      e.preventDefault();
      play.click();
    }
  }
  play.onclick=()=>{
    if(timer)return stop();
    reference.open=false;
    play.textContent="停止巡览";play.setAttribute("aria-pressed","true");
    startShot(4500);
  };
  button.onclick=()=>navigate(api.currentView===baseOverview.key?"campus":baseOverview.key);
  night.onclick=()=>{setLightingPreview("night");navigate(openingViews[0]);};
  select.onchange=()=>navigate(select.value);
  labels.onclick=()=>{showNames=!showNames;labels.setAttribute("aria-pressed",String(showNames));refresh();};
  get("base-previous").onclick=()=>navigate(step(-1));
  get("base-next").onclick=()=>navigate(step(1));
  reference.ontoggle=()=>{if(reference.open)stop();};
  api.controls.addEventListener("change",schedule);
  api.controls.addEventListener("start",stop);
  document.addEventListener("keydown",keydown);
  document.addEventListener("pointerdown",outside);
  window.addEventListener("resize",schedule);
  const changes=new MutationObserver(refresh);
  changes.observe(label,{childList:true,subtree:true,characterData:true});
  changes.observe(document.body,{attributes:true,attributeFilter:["data-browse-mode"]});
  const layout=new ResizeObserver(schedule);
  layout.observe(get("browser-sidebar"));
  const first=requestAnimationFrame(()=>{
    if(Object.hasOwn(baseViews,api.currentView)&&!document.body.classList.contains("browser-collapsed"))get("browser-collapse").click();
    refresh();
  });
  return ()=>{
    stop();cancelAnimationFrame(first);cancelAnimationFrame(frame);
    changes.disconnect();layout.disconnect();
    api.controls.removeEventListener("change",schedule);api.controls.removeEventListener("start",stop);
    document.removeEventListener("keydown",keydown);
    document.removeEventListener("pointerdown",outside);
    window.removeEventListener("resize",schedule);
    button.remove();night.remove();dock.remove();pins.remove();document.body.classList.remove("base-browsing");
  };
}

import {processStep} from "./process-stages.js";
import {linkService, serviceLabels, portName} from "./equipment-process.js";

const ns="http://www.w3.org/2000/svg";
const soap = { title:"皂化产线", full:"歧化松香酸钾皂", subtitle:"松香主线在皂化釜与碱液支线汇合，随后调配、冷却、过滤并进入成品罐。",
  nodes:[
    ["M-101","松香熔融",9,48],["D-101","歧化反应",29,48],["F-101A","密闭过滤",49,48],
    ["B-101","缓冲",69,48],["R-201","皂化反应",89,48],["V-203","产品调配",89,82],
    ["E-201","产品冷却",69,82],["F-201","精细过滤",49,82],["TK-301","成品储存",29,82],
    ["V-202","软化水",49,15],["V-201","碱液配制",69,15]] };
const bd = { title:"丁二烯碱洗", full:"丁二烯碱洗", subtitle:"沿进料、碱洗、水洗、分离追踪物料。新鲜碱液从支线进入，三个容器的密闭排液汇入收集罐。",
  nodes:[
    ["SP-701","球罐供料",7.2,48],["BD-V-111","进料缓冲",21.5,48],["BD-P-101A","进料泵",35.8,48],
    ["BD-V-101","碱洗",50.1,48],["BD-V-102","水洗",64.4,48],["BD-V-103","分离",78.7,48],["BD-E-101","辅助换热",93,48],
    ["BD-TK-101","新鲜碱液",21.5,15],["BD-P-102A","碱液输送",35.8,15],["BD-TK-102","废碱收集",64.4,83]] };
export const processLines={SOAP:soap,BD01:bd};
const lines=processLines;
const colors={process:"#76d5d0",supply:"#edbd73",drain:"#a5a6ce",utility:"#9fbbc6",other:"#9fbbc6"};
function el(tag,text,cls) {
  const node=document.createElement(tag); if(text)node.textContent=text; if(cls)node.className=cls; return node;
}
function svgEl(tag, attrs){
  const node=document.createElementNS(ns,tag);for(const [key,v] of Object.entries(attrs))node.setAttribute(key,String(v));return node;
}
// All edges come from the same connection register as the physical pipelines.
// The manual coordinates provide a stable reading order for the two desktop diagrams.
export function bindProcessMap(button, metadata, selectEquipment, defaultLine=()=>"SOAP") {
  let dialog=null;
  function open(){
    if(dialog?.open)return;
    dialog=el("dialog",null,"plant-process-map");
    dialog.setAttribute("aria-label","生产工艺与设备");
    const header=el("header"), title=el("h2","生产工艺与设备"), close=el("button","关闭");
    close.type="button"; close.setAttribute("aria-label","关闭工艺流程"); close.onclick=()=>dialog.close();
    header.append(title,close);
    const bar=el("div",null,"process-line-switch");
    bar.setAttribute("role","group");bar.setAttribute("aria-label","选择生产线");
    const summary=el("p",null,"process-summary"), viewport=el("div",null,"process-map-viewport");
    const board=el("div",null,"process-map-board"), foot=el("footer"), legend=el("div",null,"process-map-legend");
    const note=el("p","指向工段查看说明，点击设备查看剖面。连线按模型管口登记绘制。");
    const track=el("button","沿线追踪","process-track-start");
    track.type="button";
    function follow(tag){
      const hash="#/dashboard?trace="+encodeURIComponent(board.dataset.processLine)+(tag?"&step="+encodeURIComponent(tag):"");
      host.close();
      if(window.parent!==window && window.frameElement?.id==="model-browser-frame") window.parent.location.hash=hash;
      else if(document.querySelector(".twin-panel")) location.hash=hash;
      else location.href="../index.html"+hash;
    }
    track.onclick=()=>follow();
    const detail=el("section",null,"process-map-detail"), head=el("div"), choice=el("select"), material=el("span"), description=el("p");
    choice.setAttribute("aria-label","选择工段详情");
    const show=el("button","三维追踪此工段");show.type="button";show.onclick=()=>follow(choice.value);
    head.append(choice,material,show);detail.append(head,description);
    viewport.append(board);foot.append(legend,track,note);
    dialog.append(header,bar,summary,viewport,detail,foot); document.body.append(dialog);
    const host=dialog;
    const menu=button.closest("details"), returnTo=menu?.querySelector("summary") || button;
    if(menu)menu.open=false;
    host.addEventListener("close",()=>{host.remove(); if(dialog===host)dialog=null; if(returnTo.isConnected)returnTo.focus({preventScroll:true});},{once:true});
    host.addEventListener("keydown",event=>{
      if(event.key!=="Escape")return;
      event.preventDefault();event.stopPropagation();host.close();
    });
    host.addEventListener("click",e=>{if(e.target===host){const b=host.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)host.close();}});
    for(const [key,line] of Object.entries(lines)){
      const tab=el("button",line.title); tab.type="button"; tab.dataset.processLine=key;tab.onclick=()=>draw(key);bar.append(tab);
    }
    function draw(key){
      const line=lines[key], nodes=new Map(line.nodes.map(n=>[n[0],n])), compact=key==="BD01";
      for(const tab of bar.children)tab.setAttribute("aria-pressed", String(tab.dataset.processLine===key));
      summary.textContent=line.subtitle;board.replaceChildren();legend.replaceChildren();
      board.classList.toggle("compact",compact); board.dataset.processLine=key;
      const svg=svgEl("svg",{viewBox:"0 0 1000 300",preserveAspectRatio:"none","aria-hidden":"true"}),defs=svgEl("defs",{});
      svg.append(defs);board.append(svg);
      const links=metadata.connections.filter(c=>nodes.has(c.source)&&nodes.has(c.target));
      for(const service of new Set(links.map(linkService))){
        const marker=svgEl("marker",{id:"process-tip-"+service,viewBox:"0 0 8 8",refX:7,refY:4,markerWidth:5,markerHeight:5,orient:"auto"});
        marker.append(svgEl("path",{d:"M0 0 8 4 0 8z",fill:colors[service]}));defs.append(marker);
        const label=el("span",serviceLabels[service]);label.style.setProperty("--wire-color",colors[service]);label.dataset.service=service;legend.append(label);
      }
      for(const link of links){
        const [, ,ax,ay]=nodes.get(link.source),[, ,bx,by]=nodes.get(link.target);
        const x=ax*10,y=ay*3,u=bx*10,v=by*3,dy=Math.sign(v-y),dx=Math.sign(u-x);
        const hw=compact?57:70,hh=24, service=linkService(link);
        let d;
        if(ay===by)d="M"+(x+dx*hw)+" "+y+" H"+(u-dx*(hw+2));
        else if(ax===bx)d="M"+x+" "+(y+dy*hh)+" V"+(v-dy*(hh+2));
        else if(service==="drain"){
          // Separate the side entries from the central top inlet in the schematic.
          d="M"+x+" "+(y+hh)+" V"+v+" H"+(u-dx*(hw+2));
        }else d="M"+(x+dx*hw)+" "+y+" H"+u+" V"+(v-dy*(hh+2));
        const wire=svgEl("path",{d,fill:"none",stroke:colors[service],"stroke-width":2,"marker-end":"url(#process-tip-"+service+")",
          "data-edge":link.source+"/"+link.target,"stroke-dasharray":service==="drain"?"5 4":"none"});
        const info=svgEl("title",{});info.textContent=link.source+" "+portName(link.source_port)+" → "+link.target+" "+portName(link.target_port);
        wire.append(info);svg.append(wire);
      }
      function inspect(tag){
        const info=processStep(tag);choice.value=tag;detail.dataset.step=tag;
        material.textContent=info.feed+" → "+info.product;description.textContent=info.action;
        for(const node of board.querySelectorAll("[data-process-device]"))node.classList.toggle("current",node.dataset.processDevice===tag);
        for(const wire of svg.querySelectorAll("[data-edge]"))wire.classList.toggle("current",wire.dataset.edge.split("/").includes(tag));
      }
      choice.replaceChildren();choice.onchange=()=>inspect(choice.value);
      for(const [tag,name,x,y] of line.nodes){
        const opt=el("option",name+"　"+tag);opt.value=tag;choice.append(opt);
        const node=el("button",null,"process-map-device");node.type="button";node.dataset.processDevice=tag;
        node.style.left=x+"%";node.style.top=y+"%";node.append(el("strong",name),el("small",tag));
        const linksHere=links.filter(l=>l.target===tag||l.source===tag);
        node.title=(metadata.equipment_names?.[tag]||name)+" · "+tag+"\n"+linksHere.map(l=>l.source+" "+portName(l.source_port)+" → "+l.target+" "+portName(l.target_port)).join("\n");
        node.setAttribute("aria-label",name+" "+tag+"，查看设备剖面");
        node.onfocus=node.onpointerenter=()=>inspect(tag);
        node.onclick=()=>{host.close();selectEquipment(tag);};board.append(node);
      }
      inspect(line.nodes[0][0]);
    }
    draw(defaultLine()==="BD01"?"BD01":"SOAP");
    host.showModal();
  }
  button.addEventListener("click",open);
  return ()=>{button.removeEventListener("click",open);if(dialog?.open)dialog.close();};
}


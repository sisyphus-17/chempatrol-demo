const sources = new Map();
let loading;

export const isLedgerReference = item => item?.positionStatus === "unverified" && item.coordinateSpace === "model-local";
export const referenceSource = tag => sources.get(tag);
export const bindingAction = binding => !binding ? "关联模型" : binding.modelTag?.startsWith("REF-") ? "示意模型 · 位置待核实" : "三维定位";

export function loadLedgerReferences(load) {
  if (!loading) {
    loading = load(new URL("./assets/ledger-equipment.glb",import.meta.url).href).then(gltf => {
      for (const scene of gltf.scenes) {
        const root = scene.children.find(node => node.userData?.positionStatus === "unverified");
        if (!root?.userData.equipment_tag) continue;
        root.traverse(node => {
          if (!node.isMesh) return;
          for (let owner = node; owner; owner = owner.parent) {
            if (owner.userData.reference_part) {
              node.userData.reference_part = owner.userData.reference_part;
              break;
            }
          }
        });
        sources.set(root.userData.equipment_tag,root);
      }
      if (!sources.size) throw Error("示意模型文件缺少设备位号");
    }).catch(error => { loading = undefined; throw error; });
  }
  return loading;
}

export function mountLedgerReference(host, entry, stage, createViewer, catalog = [entry]) {
  const page = document.createElement("section");
  page.className = "ledger-reference-view";
  page.innerHTML = '<header><div><small></small><h2></h2><span>独立示意模型 · 位置待核实</span></div><a class="p-button">设备台账详情 ↗</a></header><div class="ledger-reference-canvas"></div><footer><div role="group" aria-label="模型视图"><button type="button" data-level="2">外观</button><button type="button" data-level="3">剖面</button></div><label hidden>剖切深度 <input type="range" min="0" max="100" value="50"></label><button type="button" data-fit>复位视角</button><small role="status">正在加载设备模型</small></footer>';
  host.replaceChildren(page);
  page.querySelector("header small").textContent = entry.deviceId;
  page.querySelector("h2").textContent = entry.name;
  page.querySelector("a").href = "#/device/"+encodeURIComponent(entry.deviceId)+"/cutaway";
  const switcher = document.createElement("label"), choices = document.createElement("select");
  switcher.className = "ledger-equipment-switch";
  switcher.append("切换设备", choices);
  const plant = document.createElement("optgroup"), references = document.createElement("optgroup");
  plant.label = "厂区设备";
  references.label = "台账示意模型 · 位置待核实";
  for (const item of catalog) {
    const reference = isLedgerReference(item);
    const code = reference ? item.deviceId : item.tag;
    const caption = item.name && item.name !== code ? code + " · " + item.name : code;
    (reference ? references : plant).append(new Option(caption, item.tag));
  }
  choices.append(plant, references);
  choices.value = entry.tag;
  page.querySelector("header a").before(switcher);
  const viewport = page.querySelector(".ledger-reference-canvas"), depth=page.querySelector("input");
  const viewer=createViewer(viewport,{onState:state=>{
    const cut=state.stage===3;
    depth.closest("label").hidden=!cut;
    for(const button of page.querySelectorAll("[data-level]"))button.setAttribute("aria-pressed",String(Number(button.dataset.level)===(cut?3:2)));
    page.querySelector("[role=status]").textContent=state.error||(!state.ready?"正在加载设备模型":"拖动旋转，滚轮缩放");
  }});
  viewer.select(entry.tag,stage===3?3:2);
  choices.addEventListener("change", () => {
    const level = viewer.state().stage === 3 ? 3 : 2;
    location.hash = "#/twin/model/" + encodeURIComponent(choices.value) + "/" + level;
  });
  page.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if(button?.dataset.level)viewer.setStage(Number(button.dataset.level));
    else if(button?.hasAttribute("data-fit"))viewer.reset();
  });
  depth.addEventListener("input",()=>viewer.setDepth(Number(depth.value)));
  return ()=>{viewer.dispose();page.remove();};
}


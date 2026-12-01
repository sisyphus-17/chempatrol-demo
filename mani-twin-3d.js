function loaded(element, accepts = () => true) {
  return new Promise((resolve, reject) => {
    function onLoad() {
      if (!accepts()) return;
      element.removeEventListener("load", onLoad);
      resolve();
    }
    element.addEventListener("load", onLoad);
    element.addEventListener("error", () => reject(new Error("Dashboard preview could not load")), { once: true });
  });
}

async function openDashboard(host, frame) {
  const original = new URL("./index.html?mani-patrol-preview=1", import.meta.url).href;
  const ready = loaded(frame, () => frame.contentDocument?.URL.split("#")[0] === original &&
    frame.contentDocument.readyState === "complete");
  frame.src = original;
  host.prepend(frame);
  await ready;

  const dashboard = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!doc) throw new Error("Dashboard document is unavailable");

  const stylesheet = doc.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = new URL("./mani-preview.css", import.meta.url).href;
  const styleReady = loaded(stylesheet);
  doc.documentElement.classList.add("mani-preview");
  doc.head.append(stylesheet);
  await styleReady;

  // The cockpit registers its model host after fetching its project data.
  while (frame.isConnected && !dashboard.__modelBrowserHost) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!frame.isConnected || dashboard.__cockpit?.failed3d) {
    throw new Error("Dashboard model renderer is unavailable");
  }
  await dashboard.__modelBrowserHost.model();
  const viewport = doc.querySelector("#viewport canvas");
  const rig = dashboard.__maniPreviewCamera;
  if (!viewport || !rig?.setCourse) throw new Error("Expected the cockpit V7.1 patrol preview");
  viewport.setAttribute("aria-label", "三维厂区与 MANI 实车巡检区");
  return {doc, rig};
}

export async function createPatrolTwin(host, plan, pickStation) {
  const frame = document.createElement("iframe");
  frame.title = "厂区三维实车同步";
  frame.className = "patrol-preview-frame";
  frame.style.visibility = "hidden";
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Dashboard preview took too long to load")), 45000);
  });
  let dashboard;
  try {
    dashboard = await Promise.race([openDashboard(host, frame), deadline]);
  } catch (error) {
    frame.remove();
    throw error;
  } finally {
    clearTimeout(timer);
  }

  const {doc, rig} = dashboard;
  let visible = false, mode = "lines", fittedAspect = 0;
  rig.setCourse(plan);
  const labels = [...doc.querySelectorAll(".mani-course-station")];
  const markers = new Map();
  for (const station of plan.stations) {
    const label = labels.find(node => node.textContent === station.id);
    if (!label) {
      frame.remove();
      throw new Error("Missing projected station " + station.id);
    }
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "mani-pick-station";
    button.dataset.station = station.id;
    button.textContent = station.id;
    button.setAttribute("aria-label", station.id + " " + station.name);
    button.title = station.id + " " + station.name;
    let press = null;
    button.addEventListener("pointerdown", event => {
      press = event.button === 0 && event.isPrimary ? {x:event.clientX, y:event.clientY} : null;
      if (press) button.setPointerCapture(event.pointerId);
      event.stopPropagation();
    });
    button.addEventListener("pointermove", event => {
      if (press && Math.hypot(event.clientX-press.x,event.clientY-press.y)>5) press = null;
    });
    button.addEventListener("pointercancel", () => {press = null;});
    button.addEventListener("click", event => {
      event.stopPropagation();
      const tap = press && Math.hypot(event.clientX-press.x,event.clientY-press.y)<=5;
      press = null;
      if (!button.disabled && (event.detail === 0 || tap)) pickStation(station.id);
    });
    label.replaceChildren(button);
    markers.set(station.id, button);
  }
  function setCamera(next) {
    mode = next;
    fittedAspect = frame.clientWidth / frame.clientHeight;
    rig.setCourseView(next);
  }
  new ResizeObserver(() => {
    const aspect = frame.clientWidth / frame.clientHeight;
    if (visible && mode === "lines" && Number.isFinite(aspect) &&
        Math.abs(aspect - fittedAspect) > .03) setCamera(mode);
  }).observe(frame);

  return {
    setSelection({order, locked}) {
      for (const station of plan.stations) {
        const button = markers.get(station.id);
        const index = order.indexOf(station.id);
        button.disabled = locked;
        button.setAttribute("aria-pressed", String(index !== -1));
        button.setAttribute("aria-label", station.id + " " + station.name + (index === -1 ? "" : "，第 " + (index+1) + " 点"));
        if (index === -1) delete button.dataset.order;
        else button.dataset.order = String(index+1);
      }
    },
    setFrame(value) { rig.setFrame(value); },
    setVisible(show) {
      if (visible === show) return;
      visible = show;
      rig.setVisible(show);
      doc.documentElement.classList.toggle("workspace-mode", !show);
      frame.style.visibility = show ? "" : "hidden";
      if (show) setCamera(mode);
    },
    setCamera,
  };
}

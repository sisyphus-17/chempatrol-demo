// The modeling workspace and the map editor share the same bundle.
async function loadModelingWorkspace() {
  const route = location.hash.split("?")[0];
  if (route !== "#/ai-modeling" && route !== "#/twin") return;
  try {
    await import("./ai-modeling.js?v=20261215");
    window.removeEventListener("hashchange", loadModelingWorkspace);
  } catch (error) {
    console.error("AI 设备建模模块加载失败", error);
  }
}

window.addEventListener("hashchange", loadModelingWorkspace);
loadModelingWorkspace();

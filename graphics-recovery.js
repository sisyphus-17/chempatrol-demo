
export function watchGraphics(renderer, {lost = () => {}, restore, failed = console.warn}) {
  const canvas = renderer.domElement;
  const events = new AbortController();
  const options = {signal:events.signal};
  let interrupted = false, pending = 0;

  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    cancelAnimationFrame(pending);
    interrupted = true;
    lost();
  }, options);
  canvas.addEventListener("webglcontextrestored", () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      try {
        restore();
        renderer.shadowMap.needsUpdate = true;
      } catch (error) {
        failed(error);
      } finally {
        interrupted = false;
      }
    });
  }, options);
  return {
    get interrupted() { return interrupted; },
    dispose() { events.abort(); cancelAnimationFrame(pending); }
  };
}


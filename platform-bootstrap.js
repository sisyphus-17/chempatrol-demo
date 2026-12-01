
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function loadPlatformBootstrap(read, reportRetry, pause = wait) {
  let delay = 450;
  for (;;) {
    try {
      const snapshot = await read();
      if (!snapshot?.business || !snapshot.collector?.view || !snapshot.collector.points) {
        throw Error("平台初始化数据尚未就绪");
      }
      return snapshot;
    } catch (error) {
      reportRetry(error);
      await pause(delay);
      delay = Math.min(5000, delay * 2);
    }
  }
}


const ENDPOINT = '/api/vision/tank-recordings';
const SEGMENT_MS = 1000;
const PART_BYTES = 1024 * 1024;
const BUFFER_BYTES = 8 * PART_BYTES;

async function request(path, options) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (response.ok) return await response.json();
      const error = new Error((await response.json().catch(() => ({}))).error || '本机保存录像失败。');
      error.status = response.status;
      throw error;
    } catch (error) {
      if (attempt === 2 || (error.status >= 400 && error.status < 500)) throw error;
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
}

export async function lastTankRecording() {
  return (await request(ENDPOINT)).recording;
}

export function startTankRecording(source) {
  const type = ['video/webm;codecs=vp8', 'video/webm']
    .find(value => globalThis.MediaRecorder?.isTypeSupported(value));
  if (!type || !source.captureStream) throw new Error('当前浏览器无法录制 WebM 视频。');

  const path = ENDPOINT + '/' + crypto.randomUUID();
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const pixels = canvas.getContext('2d', { alpha: false });
  const stream = canvas.captureStream(0);
  const [track] = stream.getVideoTracks();
  const { promise: done, resolve, reject } = Promise.withResolvers();
  const started = performance.now();
  let nextFrame = started;
  let ended;
  let bytes = 0;
  let buffered = 0;
  let prefix;
  let queue = Promise.resolve();
  let writeError;
  let captureError;
  let recorder;

  function frame(now) {
    if (recorder.state !== 'recording' || now < nextFrame) return;
    nextFrame = now + 29;
    track.requestFrame();
    pixels.drawImage(source, 0, 0, canvas.width, canvas.height);
  }

  function stop() {
    ended ??= performance.now();
    if (recorder.state !== 'inactive') recorder.stop();
  }

  async function append(chunk) {
    if (bytes === 0) {
      // MediaRecorder can split the four-byte EBML identifier across blobs.
      if (prefix) chunk = new Blob([prefix, chunk]);
      prefix = chunk.size < 4 ? chunk : undefined;
      if (prefix) return;
    }
    for (let offset = 0; offset < chunk.size; offset += PART_BYTES) {
      const body = await chunk.slice(offset, offset + PART_BYTES).arrayBuffer();
      const result = await request(path, {
        method: 'PUT', body,
        headers: { 'Content-Type': 'application/octet-stream', 'X-Recording-Offset': String(bytes) },
      });
      if (result.bytes !== bytes + body.byteLength) throw new Error('本机确认的录像片段大小不一致。');
      bytes = result.bytes;
    }
  }

  try {
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1600000 });
    recorder.addEventListener('dataavailable', ({ data }) => {
      if (!data.size || writeError) return;
      if (buffered + data.size > BUFFER_BYTES) {
        captureError = new Error('本机写入速度不足，已停止录像。');
        stop();
        return;
      }
      buffered += data.size;
      queue = queue.then(async () => {
        if (!writeError) await append(data);
      }).catch(error => {
        writeError = error;
        stop();
      }).finally(() => { buffered -= data.size; });
    });
    recorder.addEventListener('error', () => {
      captureError = new Error('视频编码已中断。');
      stop();
    }, { once: true });
    recorder.addEventListener('stop', async () => {
      ended ??= performance.now();
      track.stop();
      try {
        await queue;
        if (!bytes) throw writeError || captureError || new Error('这段录像没有收到画面。');
        const saved = await request(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bytes }),
        });
        if (saved.url !== path || saved.bytes !== bytes) throw new Error('本机未能确认录像文件。');
        resolve({ ...saved, seconds: (ended - started) / 1000, partial: Boolean(writeError || captureError) });
      } catch (error) {
        reject(error);
      }
    }, { once: true });
    recorder.start(SEGMENT_MS);
    frame(started);
  } catch (error) {
    track.stop();
    throw error;
  }
  return { started, frame, stop, done };
}

const MAX_HEADER = 8192;
const MAX_JPEG = 2 * 1024 * 1024;
const decoder = new TextDecoder();

function headerEnd(bytes) {
  const limit = Math.min(bytes.length - 3, MAX_HEADER);
  for (let offset = 0; offset < limit; offset++) {
    if (bytes[offset] === 13 && bytes[offset + 1] === 10 &&
        bytes[offset + 2] === 13 && bytes[offset + 3] === 10) return offset;
  }
  return -1;
}

/** The ESP32 sends a Content-Length with each JPEG part. TCP chunks may split any part. */
export async function* jpegFrames(response) {
  const type = response.headers.get('content-type') || '';
  const boundary = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  if (!response.body || !/^multipart\/x-mixed-replace\s*;/i.test(type) || !boundary)
    throw new Error('摄像头返回了无法读取的视频格式。');

  const marker = '--' + (boundary[1] || boundary[2]);
  const reader = response.body.getReader();
  let buffered = new Uint8Array();
  let frameLength = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      if (buffered.length) {
        const combined = new Uint8Array(buffered.length + value.length);
        combined.set(buffered);
        combined.set(value, buffered.length);
        buffered = combined;
      } else {
        buffered = value;
      }

      while (buffered.length) {
        if (!frameLength) {
          const end = headerEnd(buffered);
          if (end < 0) {
            if (buffered.length > MAX_HEADER) throw new Error('摄像头视频帧头无效。');
            break;
          }
          const [part, ...headers] = decoder.decode(buffered.subarray(0, end)).trimStart().split('\r\n');
          if (part === marker + '--') return;
          const length = headers.find(line => /^content-length:\s*\d+\s*$/i.test(line));
          frameLength = Number(length?.split(':')[1]);
          if (part !== marker || !Number.isInteger(frameLength) || frameLength < 4 || frameLength > MAX_JPEG)
            throw new Error('摄像头视频帧头无效。');
          buffered = buffered.subarray(end + 4);
        }
        if (buffered.length < frameLength) break;
        const frame = buffered.subarray(0, frameLength);
        buffered = buffered.subarray(frameLength);
        frameLength = 0;
        if (frame[0] !== 0xff || frame[1] !== 0xd8 || frame.at(-2) !== 0xff || frame.at(-1) !== 0xd9)
          throw new Error('摄像头返回了损坏的 JPEG 帧。');
        yield frame;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export const MAX_REVIEW_DELAY_MS = 2000;
// Leave the browser time to paint or clear the canvas before the two-second limit.
export const DISPLAY_DEADLINE_MS = MAX_REVIEW_DELAY_MS - 350;

// Each entry contains the original picture and the detections from that exact frame.
export class ReviewTimeline {
  #frames = [];

  add(frame) {
    this.#frames = this.#frames.filter(item => frame.at - item.at < MAX_REVIEW_DELAY_MS);
    this.#frames.push(frame);
  }

  *eligible(now, afterSequence) {
    for (let i = this.#frames.length - 1; i >= 0; i--) {
      const frame = this.#frames[i];
      const age = now - frame.at;
      if (age >= DISPLAY_DEADLINE_MS || frame.sequence <= afterSequence) break;
      if (!frame.unreadable) yield frame;
    }
  }

}

export const SIDE = 88,
  STEP = 40,
  PIXELS = SIDE * SIDE;

// When a camera frame was taken, in milliseconds. WebKit can report a media
// time of zero for every live frame, which would stop phrases from ending.
export const frameTime = (meta) => meta.captureTime ?? meta.presentationTime;

export function decode(logits, tokens) {
  const n = tokens.length;
  if (!n || !logits.length || logits.length % n)
    throw Error("Invalid model output");
  let prev = -1,
    text = "";
  for (let i = 0; i < logits.length; i += n) {
    let id = 0;
    for (let j = 1; j < n; j++) if (logits[i + j] > logits[i + id]) id = j;
    if (id !== prev && id !== 0 && id !== n - 1) text += tokens[id];
    prev = id;
  }
  return text.replaceAll("▁", " ").trim().toLowerCase();
}

// Select the nearest observed frame at each 25 Hz model timestamp.
export function resample(frames, motion) {
  const first = frames[0].time,
    last = frames.at(-1).time;
  const count = Math.min(500, 1 + Math.round((last - first) / STEP));
  const video = new Uint8Array(count * PIXELS);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const t = first + i * STEP;
    while (
      j + 1 < frames.length &&
      frames[j + 1].time - t <= t - frames[j].time
    )
      j++;
    video.set(frames[j].pixels, i * PIXELS);
    motion?.push(frames[j].motion ?? null);
  }
  return video;
}

// Keep a short pre-roll to capture closed consonants. Silence closes an
// utterance. Limit the window so inference cost stays bounded during long runs.
export class Segmenter {
  frames = [];
  active = false;
  lastMotion = 0;
  lastDraft = 0;
  finish() {
    const ready =
      this.active &&
      this.frames.length >= 10 &&
      this.frames.at(-1).time - this.frames[0].time >= 480;
    const clip = ready ? this.frames : null;
    this.frames = [];
    this.active = false;
    return clip;
  }
  push(frame) {
    const { time, gap, width, thresholds } = frame;
    this.frames.push(frame);
    if (!this.active)
      while (time - this.frames[0].time > 360) this.frames.shift();
    const moving = this.frames.some(
      (f) =>
        f.thresholds === thresholds &&
        time - f.time < 220 &&
        (Math.abs(f.gap - gap) > (thresholds?.gap ?? 0.035) ||
          Math.abs(f.width - width) > (thresholds?.width ?? 0.055)),
    );
    if (moving) {
      if (!this.active) this.lastDraft = this.frames[0].time;
      this.active = true;
      this.lastMotion = time;
    }
    if (!this.active) return;
    const length = time - this.frames[0].time,
      quiet = time - this.lastMotion;
    if (quiet >= 620 || (length >= 4800 && quiet >= 180) || length >= 7200) {
      return { frames: this.finish(), final: true };
    }
    if (time - this.lastDraft >= 1300) {
      this.lastDraft = time;
      return { frames: this.frames.slice(), final: false };
    }
  }
}

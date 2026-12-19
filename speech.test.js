import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, Segmenter, resample, PIXELS, frameTime } from "./speech.js";

test("CTC collapses adjacent repeats but preserves repeats separated by blanks", () => {
  const tokens = ["<blank>", "▁HE", "L", "O", "▁WORLD", "<eos>"];
  const logits = [0, 1, 1, 2, 0, 2, 3, 4, 5].flatMap((id) =>
    tokens.map((_, i) => (i === id ? 0 : -10)),
  );
  assert.equal(decode(logits, tokens), "hello world");
});
test("resample variable frame times to 25 Hz without modifying the source", () => {
  const clip = [0, 32, 71, 126].map((time) => ({
    time,
    pixels: new Uint8Array(PIXELS).fill(time),
  }));
  const out = resample(clip);
  assert.equal(out.length, 4 * PIXELS);
  assert.equal(out[2 * PIXELS], 71);
  assert.equal(out[3 * PIXELS], 126);
});
function simulate(seconds, move) {
  const segment = new Segmenter();
  const results = [];
  for (let time = 0; time < seconds * 1000; time += 40) {
    const job = segment.push({ time, width: 0.7, gap: move(time) ? 0.15 : 0 });
    if (job) results.push(job);
  }
  return results;
}
test("no speech jobs for a still face", () => {
  assert.deepEqual(
    simulate(10, () => false),
    [],
  );
});
test("drafts update and pauses finalize once per phrase", () => {
  const jobs = simulate(8, (t) => t % 4000 < 2550 && t % 160 < 80);
  assert.equal(jobs.filter((job) => job.final).length, 2);
  assert.ok(jobs.filter((job) => !job.final).length >= 2);
  assert.ok(jobs.every((job) => job.frames.length > 10));
});
test("long uninterrupted motion bounds inference windows", () => {
  const jobs = simulate(16, (t) => t % 160 < 80);
  assert.equal(jobs.filter((job) => job.final).length, 2);
  assert.ok(jobs.every((job) => job.frames.length <= 181));
});

test("phrases end when the browser reports no media time", () => {
  const segment = new Segmenter();
  const jobs = [];
  for (let i = 0; i < 90; i++) {
    const at = 5000 + i * 33;
    const time = frameTime({ mediaTime: 0, presentationTime: at + 4, captureTime: at });
    const gap = i < 45 ? (i % 8) * 0.02 : 0;
    const job = segment.push({ time, gap, width: 0.9 });
    if (job) jobs.push(job.final);
  }
  assert.deepEqual(jobs.at(-1), true);
  assert.equal(frameTime({ mediaTime: 0, presentationTime: 7 }), 7);
});

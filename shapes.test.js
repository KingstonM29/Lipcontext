import test from "node:test";
import assert from "node:assert/strict";
import { Neutral, Scale, cardScale, measure, shape } from "./shapes.js";

// A 1000x1000 picture with eyes 200 px apart.
function face({ gap = 0, width = 160, iris = 40, turn = 0 } = {}) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const put = (id, x, y, z = 0) =>
    (points[id] = { x: x / 1000, y: y / 1000, z: z / 1000 });
  const depth = 240 * Math.tan((turn * Math.PI) / 180);
  put(33, 380, 400, 0), put(133, 420, 400), put(362, 580, 400);
  put(263, 620, 400, depth);
  put(61, 500 - width / 2, 600), put(291, 500 + width / 2, 600);
  put(13, 500, 600 - gap / 2), put(14, 500, 600 + gap / 2);
  put(469, 400 + iris / 2, 400), put(471, 400 - iris / 2, 400);
  put(474, 600 + iris / 2, 400), put(476, 600 - iris / 2, 400);
  return points;
}
const read = (options) => measure(face(options), 1000, 1000);

test("mouth size is measured against the space between the eyes", () => {
  const m = read({ gap: 20, width: 100 });
  assert.equal(m.open.toFixed(2), "0.10");
  assert.equal(m.width.toFixed(2), "0.50");
  assert.equal(m.eyesByIris.toFixed(1), "58.5"); // 200 px / 40 px * 11.7 mm
});

test("one noisy iris reading barely moves the scale", () => {
  const scale = new Scale();
  for (let i = 0; i < 60; i++) scale.push(62 + (i % 2));
  scale.push(90);
  assert.ok(Math.abs(scale.eyeMm - 62.5) <= 0.5);
});

test("a saved calibration replaces the iris estimate", () => {
  const scale = new Scale(61.2);
  scale.push(70);
  assert.equal(scale.eyeMm, 61.2);
  assert.equal(scale.calibrated, true);
  assert.equal(new Scale().eyeMm, null);
});

test("an untracked iris gives no millimetres", () => {
  const m = measure(face().slice(0, 468), 1000, 1000);
  assert.equal(m.eyesByIris, null);
});

test("a turned head is reported because widths look too small", () => {
  assert.equal(read({ turn: 5 }).turned, false);
  assert.equal(read({ turn: 25 }).turned, true);
  assert.equal(read({ turn: -25 }).turned, true);
});

test("a bank card sets the space between the eyes", () => {
  // The card is 85.6 mm and 267.5 px wide here, so 200 px is 64 mm.
  const mm = cardScale(face(), 1000, 1000, [100, 100], [367.5, 100]);
  assert.equal(mm.toFixed(1), "64.0");
  assert.equal(cardScale(face(), 1000, 1000, [100, 100], [140, 100]), null);
  assert.equal(cardScale(face(), 1000, 1000, [0, 0], [900, 0]), null);
});

test("shapes compare the mouth with its own resting width", () => {
  const at = (gap, width) => shape(read({ gap, width }), 0.8);
  assert.equal(at(0, 160), "closed");
  assert.equal(at(12, 160), "parted");
  assert.equal(at(50, 160), "open");
  assert.equal(at(14, 125), "rounded");
  assert.equal(at(14, 185), "spread");
  assert.equal(at(0, 185), "closed");
});

test("resting width follows the person and ignores brief movement", () => {
  const neutral = new Neutral();
  for (let i = 0; i < 100; i++) neutral.push(0.8);
  for (let i = 0; i < 20; i++) neutral.push(0.55);
  assert.equal(neutral.value, 0.8);
});

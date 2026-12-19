import test from "node:test";
import assert from "node:assert/strict";
import { Neutral, measure, shape } from "./shapes.js";

// A 1000x1000 picture with eyes 200 px apart and a 10 px wide iris.
function face({ gap = 0, width = 160, iris = 10 } = {}) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const put = (id, x, y) => (points[id] = { x: x / 1000, y: y / 1000, z: 0 });
  put(33, 380, 400), put(133, 420, 400), put(362, 580, 400), put(263, 620, 400);
  put(61, 500 - width / 2, 600), put(291, 500 + width / 2, 600);
  put(13, 500, 600 - gap / 2), put(14, 500, 600 + gap / 2);
  put(469, 400 + iris / 2, 400), put(471, 400 - iris / 2, 400);
  put(474, 600 + iris / 2, 400), put(476, 600 - iris / 2, 400);
  return points;
}

test("mouth size is estimated in millimetres from the iris", () => {
  const m = measure(face({ gap: 20, width: 100 }), 1000, 1000);
  assert.equal(Math.round(m.openMm), 23); // 11.7 mm iris, 10 px wide
  assert.equal(Math.round(m.widthMm), 117);
  assert.equal(m.open.toFixed(2), "0.10");
  assert.equal(m.width.toFixed(2), "0.50");
});

test("millimetres are omitted when the iris is not tracked", () => {
  const m = measure(face({ gap: 20 }).slice(0, 468), 1000, 1000);
  assert.equal(m.openMm, null);
  assert.equal(m.widthMm, null);
});

test("shapes compare the mouth with its own resting width", () => {
  const at = (gap, width) =>
    shape(measure(face({ gap, width }), 1000, 1000), 0.8);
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

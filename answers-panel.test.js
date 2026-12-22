import { test } from "node:test";
import assert from "node:assert/strict";
import { nearest, oneShot, pieces, snapping } from "./answers-panel.js";

// Two rows with a 6 pixel gap, like the menu in the small window.
const rows = [
  { left: 10, right: 400, top: 50, bottom: 110 },
  { left: 10, right: 400, top: 116, bottom: 176 },
];
const snap = { reach: 34, stick: 12 };
const at = (y, current = -1, pinching = false, x = 200) =>
  nearest(rows, { x, y, pinching }, current, snap);

test("the dot picks the target it is on, or the nearest within reach", () => {
  assert.equal(at(80), 0);
  assert.equal(at(140), 1);
  assert.equal(at(112), 0);
  assert.equal(at(114), 1);
  assert.equal(at(20), 0);
  assert.equal(at(200), 1);
});
test("nothing is picked beyond reach, or without targets", () => {
  assert.equal(at(10), -1);
  assert.equal(at(80, -1, false, 440), -1);
  assert.equal(nearest([], { x: 1, y: 1 }, -1, snap), -1);
});
test("reach is measured to the corner, not along one side", () => {
  assert.equal(at(20, -1, false, 430), -1);
  assert.equal(at(35, -1, false, 420), 0);
});
test("the picked row stays until the dot is clearly in another", () => {
  assert.equal(at(119, 0), 0);
  assert.equal(at(123, 0), 1);
  assert.equal(at(107, 1), 1);
  assert.equal(at(103, 1), 0);
});
test("a dot shaking on the border does not flicker", () => {
  let current = at(80);
  for (const y of [112, 116, 111, 118, 113, 117]) {
    current = at(y, current);
    assert.equal(current, 0);
  }
});
test("the picked row lets go a little beyond reach", () => {
  assert.equal(at(12, 0), 0);
  assert.equal(at(2, 0), -1);
});
test("pinching holds the picked row while the fingertip dips", () => {
  assert.equal(at(135, 0, true), 0);
  assert.equal(at(160, 0, true), 1);
  assert.equal(at(135, -1, true), 1);
});
test("a picked row that no longer exists is forgotten", () => {
  assert.equal(at(80, 5), 0);
});
test("snapping grows with the window", () => {
  const small = snapping(410, 340),
    large = snapping(1180, 810);
  assert.ok(small.reach >= 30 && small.reach < large.reach);
  assert.ok(small.stick >= 10 && small.stick < large.stick);
  assert.ok(large.reach <= 90);
});

test("one choice counts, and the menu closes before it runs", () => {
  const log = [];
  const choose = oneShot(() => log.push("closed"), 1000);
  assert.equal(
    choose(() => log.push("picked"), 1500),
    true,
  );
  assert.equal(
    choose(() => log.push("again"), 1600),
    false,
  );
  assert.deepEqual(log, ["closed", "picked"]);
});
test("choices in the first 400 ms are ignored, but leaving is not", () => {
  const log = [];
  const choose = oneShot(() => {}, 1000);
  assert.equal(
    choose(() => log.push("early"), 1399),
    false,
  );
  assert.equal(
    choose(() => log.push("kept"), 1010, true),
    true,
  );
  assert.deepEqual(log, ["kept"]);
});

test("sentence parts read the same as the sentence", () => {
  const read = (option) =>
    pieces(option)
      .map((p) => p.text)
      .join("");
  const words = [
    { text: "a", changed: false },
    { text: "bat", changed: true },
  ];
  assert.equal(read({ text: "a bat", parts: words }), "a bat");
  const spaced = [
    { text: "a ", changed: false },
    { text: "bat", changed: true },
  ];
  assert.equal(read({ text: "a bat", parts: spaced }), "a bat");
  assert.deepEqual(pieces({ text: "a bat" }), [
    { text: "a bat", changed: false },
  ]);
  assert.deepEqual(pieces({ text: "A bat.", parts: words }), [
    { text: "A bat.", changed: false },
  ]);
});

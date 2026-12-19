import { test } from "node:test";
import assert from "node:assert/strict";
import { fill } from "./tools/sentence-weights.js";

const floats = (bytes) => [...new Float32Array(bytes.buffer.slice(0))];
// Two outputs from three inputs, stored after eight unrelated bytes.
const source = new Uint8Array(8 + 24);
source.set(
  new Uint8Array(new Float32Array([1, -2, 0.5, 0, 0.1, -0.2]).buffer),
  8,
);
const read = (offset, length) => source.subarray(offset - 100, offset - 100 + length);

test("matrix weights are turned around and scaled to 8 bits for each output", () => {
  const out = fill({ size: 6, weights: [["matrix", 108, [2, 3], 0]] }, read);
  // Row one peaks at 2, row two at 0.2.
  assert.deepEqual([...new Int8Array(out.buffer)], [64, 0, -127, 64, 32, -127]);
});
test("scales restore the original size of each output", () => {
  const out = fill({ size: 8, weights: [["scale", 108, [2, 3], 0]] }, read);
  assert.deepEqual(floats(out), [2 / 127, Math.fround(0.2) / 127].map(Math.fround));
});
test("word tables keep one row for each word", () => {
  const out = fill({ size: 6, weights: [["rows", 108, [2, 3], 0]] }, read);
  assert.deepEqual([...new Int8Array(out.buffer)], [64, -127, 32, 0, 64, -127]);
});
test("small values are copied to their own place", () => {
  const out = fill({ size: 64 + 8, weights: [["float", 108, [2], 64]] }, read);
  assert.deepEqual(floats(out.slice(64)), [1, -2]);
  assert.ok(out.subarray(0, 64).every((v) => v === 0));
});
test("an all-zero output does not divide by zero", () => {
  const zero = () => new Uint8Array(8);
  const out = fill({ size: 2, weights: [["matrix", 0, [1, 2], 0]] }, zero);
  assert.deepEqual([...out], [0, 0]);
});

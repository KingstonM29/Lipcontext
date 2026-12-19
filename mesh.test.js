import test from "node:test";
import assert from "node:assert/strict";
import { normals, rings, triangles } from "./mesh.js";

const edges = (...list) =>
  list.flatMap(([a, b, c]) => [
    { start: a, end: b },
    { start: b, end: c },
    { start: c, end: a },
  ]);

test("mesh edges become triangles", () => {
  assert.deepEqual(triangles(edges([0, 1, 2], [2, 1, 3])), [
    [0, 1, 2],
    [2, 1, 3],
  ]);
});

test("rings count steps away from the lips", () => {
  const faces = [
    [0, 1, 2],
    [2, 1, 3],
    [3, 2, 4],
    [4, 3, 5],
  ];
  const distance = rings(faces, [0], 2);
  assert.deepEqual([...distance], [
    [0, 0],
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
  ]);
});

test("normals face the viewer whichever way a triangle winds", () => {
  const points = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  for (const face of [
    [0, 1, 2],
    [0, 2, 1],
  ]) {
    const n = normals(points, [face]);
    assert.deepEqual([...n.slice(0, 3)], [0, 0, 1]);
  }
});

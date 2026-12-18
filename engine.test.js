import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, distance, rank } from "./engine.js";

test("repeated frames do not penalize a slower speaker", () => {
  assert.equal(distance([[0], [1], [0]], [[0], [1], [1], [0]]), 0);
});
test("closest example wins across multiple recordings", () => {
  const result = compare([[1]], { bat: [[[0]], [[1]]], mat: [[[0.5]]] });
  assert.equal(result[0].word, "bat");
});
test("context breaks ties but cannot override a large motion gap", () => {
  const matches = [
    { word: "pat", gap: 0 },
    { word: "bat", gap: 0 },
  ];
  assert.equal(rank(matches, { bat: 5, pat: 0 })[0].word, "bat");
  matches[1].gap = 0.03;
  assert.equal(rank(matches, { bat: 100, pat: 0 })[0].word, "pat");
});

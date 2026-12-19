import { test } from "node:test";
import assert from "node:assert/strict";
import { hints } from "./captions.js";

test("changed words show the original and doubted words say so", () => {
  assert.deepEqual(hints("i saw a pat today", "i saw a bat today", [3, 4]), [
    null,
    null,
    null,
    "Original: pat",
    "Not sure about this word",
  ]);
});
test("captions without doubts have no hints", () => {
  assert.deepEqual(hints("hello there", "hello there"), [null, null]);
});

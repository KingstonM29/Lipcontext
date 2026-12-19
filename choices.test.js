import test from "node:test";
import assert from "node:assert/strict";
import { applyFixes, choices } from "./choices.js";

const of = (...texts) => texts.map((text, i) => ({ text, score: -i * 0.3 }));

test("each word offers what other readings had in its place", () => {
  const found = choices(
    of("a pat flew past me", "a bat flew past me", "a mat flew by me"),
  );
  assert.deepEqual(found, [[], ["bat", "mat"], [], ["by"], []]);
});

test("a missing word does not shift the choices after it", () => {
  const found = choices(of("i want to go home", "want to go rome"));
  assert.deepEqual(found, [[], [], [], [], ["rome"]]);
});

test("choices are short, unique and ordered by likelihood", () => {
  const found = choices(
    of("see it", "sea it", "she it", "sea it", "key it", "tea it"),
    3,
  );
  assert.deepEqual(found[0], ["sea", "she", "key"]);
});

test("no readings offer no choices", () => {
  assert.deepEqual(choices([]), []);
});

test("fixes replace words by position and keep the rest", () => {
  const fixes = new Map([[1, "bat"]]);
  assert.equal(applyFixes("a pat flew", fixes), "a bat flew");
  assert.equal(applyFixes("a pat flew", new Map()), "a pat flew");
  assert.equal(applyFixes("a pat flew", new Map([[1, ""]])), "a flew");
});

test("stray single letters are not offered", () => {
  assert.deepEqual(choices(of("you go", "b go", "i go")), [["i"], []]);
});

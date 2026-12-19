import test from "node:test";
import assert from "node:assert/strict";
import { normalize, errors, summarize } from "./score.js";

test("scoring ignores case and punctuation but keeps apostrophes", () => {
  assert.equal(normalize("  It’s a Bat, isn't it?\n"), "it's a bat isn't it");
});

test("word errors count substitutions, deletions and insertions", () => {
  assert.deepEqual(errors("a bat flew past me", "a pat flew me"), {
    errors: 2,
    words: 5,
  });
  assert.deepEqual(errors("hello there", ""), { errors: 2, words: 2 });
  assert.deepEqual(errors("hello", "oh hello there"), { errors: 2, words: 1 });
  assert.deepEqual(errors("Hello.", "hello"), { errors: 0, words: 1 });
});

test("summary weights by words and repeats exactly", () => {
  const results = [
    { errors: 0, words: 9 },
    { errors: 1, words: 1 },
  ];
  const a = summarize(results);
  assert.equal(a.wer, 10);
  assert.equal(a.clips, 2);
  assert.ok(a.low <= a.wer && a.high >= a.wer);
  assert.deepEqual(a, summarize(results));
});

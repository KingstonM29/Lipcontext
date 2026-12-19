import { test } from "node:test";
import assert from "node:assert/strict";
import {
  asCaption,
  findPhrase,
  fit,
  listProblem,
  makeBook,
  readList,
} from "./phrasebook.js";

const tokens = ["<blank>", "▁CALL", "▁ME", "▁HIM", "▁C", "ALL", "▁BALL", "S", "<eos>"];
const n = tokens.length;
const lips = (...rows) =>
  Float32Array.from(
    rows.flatMap((likely) => tokens.map((_, i) => Math.log(likely[i] ?? 1e-5))),
  );
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, a + " is not " + b);

test("a phrase adds up every timing and every way to spell it", () => {
  const [call] = makeBook(["Call"], tokens);
  // Whole piece: held twice, then blank on either side. Split piece: C, ALL.
  const visual = lips({ 0: 0.2, 1: 0.5, 4: 0.3 }, { 0: 0.1, 1: 0.5, 5: 0.4 });
  near(fit(visual, n, call), Math.log(0.25 + 0.1 + 0.05 + 0.12));
});
test("a repeated piece needs a blank between", () => {
  const [twice] = makeBook(["me me"], tokens);
  const none = fit(lips({ 2: 0.9 }, { 2: 0.9 }), n, twice);
  const gap = fit(lips({ 2: 0.9 }, { 0: 0.9 }, { 2: 0.9 }), n, twice);
  assert.equal(none, -Infinity);
  near(gap, 3 * Math.log(0.9));
});
test("a phrase wins when the lips nearly agree, and not otherwise", () => {
  const book = makeBook(["Call me!", "Call him"], tokens);
  // The free reading would be "ball me".
  const close = lips({ 6: 0.6, 1: 0.3 }, { 0: 0.9 }, { 2: 0.9, 3: 0.01 });
  assert.equal(findPhrase(close, n, book, Math.log(0.6 * 0.9 * 0.9)), "Call me!");
  const far = lips({ 6: 0.99 }, { 7: 0.99 }, { 0: 0.99 });
  assert.equal(findPhrase(far, n, book, 3 * Math.log(0.99)), null);
});
test("two phrases that look the same are left to the sentence reader", () => {
  const book = makeBook(["Call me", "Ball me"], tokens);
  const visual = lips({ 6: 0.45, 1: 0.45 }, { 0: 0.9 }, { 2: 0.9 });
  assert.equal(findPhrase(visual, n, book, Math.log(0.45 * 0.81)), null);
  assert.equal(findPhrase(visual, n, [], 0), null);
});
test("lists are cleaned and checked before saving", () => {
  assert.deepEqual(readList("  Call  me \n\ncall me\nThanks!"), ["Call me", "Thanks!"]);
  assert.equal(listProblem(["I’ll call you – thanks"]), null);
  assert.match(listProblem(["Meet at 5"]), /numbers as words/);
  assert.match(listProblem(["Où es-tu"]), /English letters/);
  assert.match(listProblem(["a".repeat(121)]), /Shorten/);
  assert.match(listProblem(Array(201).fill("hi")), /200/);
});
test("a matched caption keeps the saved wording and offers the other reading", () => {
  const data = asCaption("Call me!", {
    text: "ball me",
    choices: [["hall"], []],
    slots: [1],
    unsure: [0],
    ms: 5,
  });
  assert.deepEqual(data, {
    ms: 5,
    phrase: "Call me!",
    text: "call me",
    slots: [],
    unsure: [],
    choices: [["ball", "hall"], ["me"]],
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { answers } from "./answers.js";
import { asCaption } from "./phrasebook.js";

const of = (...texts) => ({
  text: texts[0],
  readings: texts.map((text, i) => ({ text, score: -i * 0.3 })),
});
const texts = (list) => list.map(({ text }) => text);

test("the caption is never offered again, whatever its case or punctuation", () => {
  const reading = of("i saw a pat", "i saw a bat", "i saw a mat");
  assert.deepEqual(texts(answers(reading, "I saw a bat.")), [
    "i saw a pat",
    "i saw a mat",
  ]);
});
test("no sentence is empty or offered twice", () => {
  const reading = of("go", "", "come", "Come!", " ", "stay");
  assert.deepEqual(texts(answers(reading, "Go.")), ["come", "stay"]);
});
test("three are offered unless another number is asked for", () => {
  const reading = of("one", "two", "three", "four", "five", "six");
  assert.equal(answers(reading, "one").length, 3);
  assert.equal(answers(reading, "one", 5).length, 5);
});
test("a different sentence beats a third near copy", () => {
  const reading = of(
    "we met him at the park",
    "we met her at the park",
    "we met them at the park",
    "we met him at the bank",
    "give me a hand with this",
  );
  const found = texts(answers(reading, "We met him at the park."));
  assert.equal(found[0], "we met her at the park");
  assert.ok(found.includes("give me a hand with this"));
});
test("variety does not bring in a sentence nobody would have said", () => {
  const reading = of("call me", "call him", "tall me", "fall me", "walk home now");
  reading.readings[4].score = -20;
  assert.ok(!texts(answers(reading, "Call me.")).includes("walk home now"));
});
test("parts spell the whole sentence and mark what differs", () => {
  const [first] = answers(of("i don't know pat", "i don't know bat"), "I don’t know Pat.");
  assert.deepEqual(first, {
    text: "i don't know bat",
    parts: [
      { text: "i", changed: false },
      { text: "don't", changed: false },
      { text: "know", changed: false },
      { text: "bat", changed: true },
    ],
  });
});
test("an added word does not mark the words after it", () => {
  const [{ parts }] = answers(of("want to go", "i want to go"), "Want to go.");
  assert.deepEqual(
    parts.map((part) => part.changed),
    [true, false, false, false],
  );
});
test("a wrong saved phrase offers what the lips spelled first", () => {
  const free = of("ball me", "call me", "tall tree", "small bee");
  // Without the phrase, a more central sentence could come first.
  free.readings.forEach((r) => (r.score = 0));
  free.readings[0].score = 0.01;
  const reading = asCaption("Call him!", free);
  assert.equal(answers(reading, "Call him!")[0].text, "ball me");
});
test("messages without readings offer nothing", () => {
  assert.deepEqual(answers({ text: "go" }, "Go."), []);
  assert.deepEqual(answers(undefined, "Go."), []);
  assert.deepEqual(answers(of("go"), "Go."), []);
});

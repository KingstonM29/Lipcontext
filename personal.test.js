import { test } from "node:test";
import assert from "node:assert/strict";
import { alignPieces, Examples, signatures, personalize } from "./personal.js";
import { resample, PIXELS } from "./speech.js";

const tokens = ["", "▁P", "AT", "▁DOG"];
const visual = (ids) =>
  ids.flatMap((id) => tokens.map((_, i) => (id === i ? 0 : -12)));
const sample = (i = 0, m = null) => ({
  v: Array.from({ length: 256 }, (_, j) => (j === i ? 100 : 0)),
  m,
});
const reading = {
  text: "a pat",
  unsure: [1],
  slots: [{ index: 1, options: [{ word: "bat", gap: 0.7 }] }],
};
test("piece alignment accounts for blanks, holds and repeated tokens", () => {
  assert.deepEqual(alignPieces(visual([0, 1, 1, 0, 1, 2, 0]), 4, [1, 1, 2]), [
    [1, 2],
    [4, 4],
    [5, 5],
  ]);
  assert.equal(alignPieces(visual([1, 1]), 4, [1, 1]), null);
});
test("the encoder and calibrated trajectory refer to the same resampled word", () => {
  const pixels = new Uint8Array(PIXELS),
    motion = [];
  resample(
    [0, 80, 120, 160, 200, 240, 280].map((time) => ({
      time,
      motion: [time / 200, 0],
      pixels,
    })),
    motion,
  );
  assert.deepEqual(motion[1], motion[2]);
  const input = {
    visual: visual([0, 0, 1, 2, 0, 3, 0, 0]),
    features: new Float32Array(8 * 768),
    tokens,
    motion,
  };
  for (let i = 0; i < 8; i++) input.features[768 * i + (i < 4 ? 0 : 1)] = 1;
  const best = { ids: [1, 2, 3], words: [{ word: "pat" }, { word: "dog" }] };
  const [pat, dog] = signatures(input, best);
  assert.equal(pat.v[0], 127);
  assert.equal(dog.v[1], 127);
  assert.equal(dog.m[4], 100);
  assert.deepEqual(signatures(input, { ...best, words: [] }), []);
});
test("re-editing an occurrence replaces its label and never supplies a second vote", () => {
  const list = new Examples();
  let e = list.teach(null, "cat", sample());
  e = list.teach(e, "Bat", sample());
  assert.equal(list.items.length, 1);
  assert.equal(list.match(sample()).word, "bat");
  assert.equal(list.match(sample()).strong, false);
  assert.equal(list.teach(e, "more words", sample()), null);
  assert.equal(list.items.length, 0);
});
test("two examples may change a close uncertain word, unless context already corrected it", () => {
  const list = new Examples();
  list.teach(null, "bat", sample());
  list.teach(null, "bat", sample());
  const loaded = new Examples(JSON.parse(JSON.stringify(list.items)));
  const suggest = (r) => loaded.suggest(r, [null, sample()]).suggestions;
  assert.equal(personalize(reading.text, "a pat", suggest(reading)), "a bat");
  assert.equal(personalize(reading.text, "a mat", suggest(reading)), "a mat");
  assert.deepEqual(suggest({ ...reading, unsure: [] }), []);
  assert.deepEqual(suggest({ ...reading, slots: [] }), []);
  loaded.teach(null, "pat", sample());
  assert.deepEqual(suggest(reading), []);
});
test("an out-of-beam fix must repeat the same mistake twice and cannot replace a negation", () => {
  const list = new Examples();
  const change = (original) =>
    list.suggest({ text: original, unsure: [0], slots: [] }, [sample()])
      .suggestions;
  for (const original of ["pat", "mat", "no", "no"])
    list.teach(null, "bat", sample(), original);
  assert.deepEqual(change("pat"), []);
  list.teach(null, "bat", sample(), "pat");
  assert.deepEqual(change("pat"), [{ index: 0, word: "bat" }]);
  assert.deepEqual(change("no"), []);
  assert.deepEqual(change("mat"), []);
});
test("calibrated movement can veto an otherwise close repeat", () => {
  const list = new Examples();
  for (let i = 0; i < 2; i++)
    list.teach(null, "bat", sample(0, Array(10).fill(0)), "pat");
  const result = list.suggest({ ...reading, slots: [] }, [
    null,
    sample(0, Array(10).fill(100)),
  ]);
  assert.deepEqual(result.suggestions, []);
});
test("invalid saved data is ignored and storage stays bounded", () => {
  const list = new Examples([null, { word: "test", sample: { v: [4] } }]);
  assert.equal(list.items.length, 0);
  for (let i = 0; i < 12; i++) list.teach(null, "hi", sample());
  assert.equal(list.items.length, 8);
  for (let i = 0; i < 300; i++)
    list.teach(
      null,
      "word" + String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)),
      sample(),
    );
  assert.equal(list.items.length, 256);
});

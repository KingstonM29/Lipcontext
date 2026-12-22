import { test } from "node:test";
import assert from "node:assert/strict";
import { opening, search, words } from "./sentence.js";

const tokens = ["<blank>", "▁A", "▁PAT", "▁BAT", "S", "<eos>"];
const n = tokens.length;
// One row of log probabilities from a few likely tokens.
const row = (likely) => tokens.map((_, i) => Math.log(likely[i] ?? 1e-6));
const lips = (...rows) => Float32Array.from(rows.flatMap(row));

// A language that remembers each beam's own words, like the real cache.
function grammar(next) {
  let beams = [""];
  return async (ids, parents) => {
    beams = ids.map((id, i) => beams[parents[i]] + tokens[id]);
    return Float32Array.from(beams.flatMap((text) => row(next(text))));
  };
}
const flat = () => ({});
const read = async (options) => {
  const [best] = await search({ size: n, ...options });
  return best ? best.ids.map((id) => tokens[id]).join("") : "";
};

test("reads the sentence the lips and the decoder agree on", async () => {
  const decoder = grammar(
    (text) =>
      ({
        "<eos>": { 1: 1 },
        "<eos>▁A": { 2: 1 },
        "<eos>▁A▁PAT": { 5: 1 },
      })[text] ?? {},
  );
  const visual = lips({ 1: 1 }, { 0: 1 }, { 2: 1 }, { 0: 1 });
  assert.equal(await read({ visual, decoder }), "▁A▁PAT");
});

test("language settles words that look alike", async () => {
  const decoder = () =>
    grammar(
      (text) =>
        ({ "<eos>": { 1: 1 }, "<eos>▁A": { 2: 0.52, 3: 0.48 } })[text] ?? {
          5: 1,
        },
    );
  const visual = lips({ 1: 1 }, { 2: 0.5, 3: 0.5 }, { 0: 1 });
  const cave = grammar((text) => (text.endsWith("▁A") ? { 3: 0.9, 2: 0.1 } : { 1: 1, 5: 1 }));
  assert.equal(await read({ visual, decoder: decoder() }), "▁A▁PAT");
  assert.equal(
    await read({ visual, decoder: decoder(), language: cave }),
    "▁A▁BAT",
  );
});

test("clear lips beat a language preference", async () => {
  const decoder = grammar(
    (text) => ({ "<eos>": { 2: 0.97, 3: 0.03 } })[text] ?? { 5: 1 },
  );
  const language = grammar((text) =>
    text === "<eos>" ? { 3: 0.9, 2: 0.1 } : { 5: 1 },
  );
  const visual = lips({ 2: 1 }, { 0: 1 });
  assert.equal(await read({ visual, decoder, language }), "▁PAT");
});

test("a sentence can have more or fewer words than the quick draft", async () => {
  const decoder = grammar(
    (text) =>
      ({
        "<eos>": { 1: 1 },
        "<eos>▁A": { 3: 1 },
        "<eos>▁A▁BAT": { 4: 0.9, 5: 0.1 },
        "<eos>▁A▁BATS": { 5: 1 },
      })[text] ?? {},
  );
  // The lips alone miss the final S.
  const visual = lips({ 1: 1 }, { 3: 1 }, { 0: 0.8, 4: 0.2 });
  assert.equal(await read({ visual, decoder }), "▁A▁BATS");
});

test("never returns more pieces than there are video frames", async () => {
  const decoder = grammar(() => ({ 1: 0.5, 4: 0.5 }));
  const [best] = await search({
    size: n,
    visual: lips({ 1: 1 }, { 4: 1 }),
    decoder,
  });
  assert.ok(best.ids.length <= 2);
});

test("an empty clip reads as nothing", async () => {
  const decoder = () => assert.fail("nothing to decode");
  assert.deepEqual(
    await search({ size: n, visual: new Float32Array(), decoder }),
    [],
  );
});

test("pieces join into words that keep their weakest confidence", () => {
  assert.deepEqual(words({ ids: [1, 3, 4], sure: [0.9, 0.8, 0.3] }, tokens), [
    { word: "a", sure: 0.9 },
    { word: "bats", sure: 0.3 },
  ]);
});

test("a typed start is kept, and the lips decide the rest", async () => {
  const decoder = () =>
    grammar(
      (text) =>
        ({
          "<eos>": { 1: 0.6, 2: 0.3, 3: 0.1 },
          "<eos>▁A": { 2: 0.9, 3: 0.1 },
        })[text] ?? { 5: 0.7, 4: 0.3 },
    );
  const visual = lips({ 1: 1 }, { 2: 0.6, 3: 0.4 }, { 0: 1 });
  const type = (starts) => read({ visual, decoder: decoder(), tokens, starts });
  assert.equal(await type(""), "▁A▁PAT");
  assert.equal(await type("a b"), "▁A▁BAT");
  assert.equal(await type("b"), "▁BAT");
  // A space finishes the word, so BATS is out.
  assert.equal(await type("a bat "), "▁A▁BAT");
  assert.equal(await type("a bats"), "▁A▁BATS");
  assert.equal(await type("x"), "");
});

test("typing is matched by its letters only", () => {
  assert.equal(opening("  It’s  5 O'Clock, "), "it's o'clock ");
  assert.equal(opening("!?"), "");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { alternatives, beamSearch } from "./candidates.js";
import { decode } from "./speech.js";
import { correct } from "./context.js";

function ambiguity(gap = 0.4) {
  const tokens = ["<blank>", "▁I", "▁SAW", "▁A", "▁P", "▁B", "AT", "<eos>"];
  const frames = [1, 0, 2, 3, 4, 6].flatMap((id) =>
    tokens.map((_, i) => (i === id ? 0 : id === 4 && i === 5 ? -gap : -20)),
  );
  const text = decode(frames, tokens);
  return { text, slots: alternatives(text, beamSearch(frames, tokens)) };
}
test("subword visual alternatives can resolve pat to bat across a pause", async () => {
  const data = ambiguity();
  assert.equal(data.text, "i saw a pat");
  assert.deepEqual(data.slots, [
    { index: 3, options: [{ word: "bat", gap: 0.4 }] },
  ]);
  const text = await correct(
    { ...data, history: "i was in a cave" },
    async (sentence, options) => {
      assert.equal(sentence, "i was in a cave. i saw a _.");
      assert.deepEqual(options, ["pat", "bat"]);
      return { bat: 6, pat: 0, cat: 20 };
    },
  );
  assert.equal(text, "i saw a bat");
});
test("strong visual evidence and weak language scores preserve the original", async () => {
  assert.deepEqual(ambiguity(3).slots, []);
  assert.equal(
    await correct(ambiguity(), () => ({ bat: 1, pat: 0 })),
    "i saw a pat",
  );
  assert.equal(await correct(ambiguity(), () => ({})), "i saw a pat");
});
test("beam search merges adjacent repeats and preserves blank-separated doubles", () => {
  const tokens = ["<blank>", "▁HE", "L", "O", "<eos>"];
  const frames = [1, 2, 2, 0, 2, 3].flatMap((id) =>
    tokens.map((_, i) => (id === i ? 0 : -20)),
  );
  assert.equal(beamSearch(frames, tokens)[0].text, "hello");
});
test("never insert, remove or change multiple words from one competing path", () => {
  const text = "we are not there";
  const paths = [
    text,
    "we are there",
    "we are now there",
    "we were not here",
    "we are not over there",
  ].map((text) => ({ text, score: 0 }));
  assert.deepEqual(alternatives(text, paths), []);
});
test("no guess for an isolated word. Previous context is bounded", async () => {
  const slots = [{ index: 0, options: [{ word: "bat", gap: 0 }] }];
  assert.equal(
    await correct({ text: "pat", slots }, () => assert.fail()),
    "pat",
  );
  const history = "old ".repeat(25) + "i saw a";
  const result = await correct({ text: "pat", slots, history }, (sentence) => {
    assert.equal(sentence.split(" ").length, 17);
    assert.ok(sentence.endsWith("i saw a _."));
    return { pat: 0, bat: 5 };
  });
  assert.equal(result, "bat");
});

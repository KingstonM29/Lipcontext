import { test } from "node:test";
import assert from "node:assert/strict";
import { caption, FEATURES, showFeatures } from "./sentence-model.js";

test("the visual model gains one output without changing its own bytes", () => {
  const model = Uint8Array.from([1, 2, 3]);
  const out = showFeatures(model);
  assert.deepEqual([...out.subarray(0, 3)], [1, 2, 3]);
  // Protobuf: model field 7 (graph) holds field 12 (output), which holds a name.
  const [graph, graphSize, output, outputSize, name, nameSize] = out.subarray(3);
  assert.deepEqual([graph, output, name], [0x3a, 0x62, 0x0a]);
  assert.equal(graphSize, out.length - 3 - 2);
  assert.equal(outputSize, graphSize - 2);
  assert.equal(
    new TextDecoder().decode(out.subarray(9, 9 + nameSize)),
    FEATURES,
  );
});

test("the best sentence carries lookalike words and the ones it doubts", () => {
  const say = (text, score, sure = []) => ({
    score,
    words: text.split(" ").map((word, i) => ({ word, sure: sure[i] ?? 1 })),
  });
  const data = caption([
    say("i saw a pat", -1, [0.9, 0.9, 0.9, 0.2]),
    say("i saw a bat", -1.4),
    say("i was at", -1.5),
  ]);
  assert.deepEqual(data, {
    text: "i saw a pat",
    slots: [{ index: 3, options: [{ word: "bat", gap: 0.4 }] }],
    unsure: [3],
    choices: [[], [], ["was"], ["bat", "at"]],
    readings: [
      { text: "i saw a pat", score: -1 },
      { text: "i saw a bat", score: -1.4 },
      { text: "i was at", score: -1.5 },
    ],
  });
});
test("no reading means no words", () => {
  assert.deepEqual(caption([]), {
    text: "",
    slots: [],
    unsure: [],
    choices: [],
    readings: [],
  });
});
test("quick spellings add choices without changing the sentence", () => {
  const read = [{ score: -1, words: [{ word: "pat", sure: 0.3 }] }];
  const data = caption(read, [
    { text: "mat", score: -4 },
    { text: "bat", score: -5 },
  ]);
  assert.equal(data.text, "pat");
  assert.deepEqual(data.choices, [["mat", "bat"]]);
  assert.deepEqual(data.slots, []);
  assert.deepEqual(data.readings, [{ text: "pat", score: -1 }]);
});

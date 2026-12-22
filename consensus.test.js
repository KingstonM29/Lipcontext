import { test } from "node:test";
import assert from "node:assert/strict";
import { consensus, combine } from "./consensus.js";
import { encodeVideo, flarePanel } from "./flare.js";

const reading = {
  text: "i saw a pat",
  unsure: [3],
  choices: [[], [], [], ["mat"]],
  slots: [],
  beam: [
    [-5, "i saw a pat"],
    [-5.1, "i saw a bat"],
  ],
  samples: [1, 2, 3, 4],
};
test("shared sentence wins over two separate top guesses", () => {
  const result = consensus(reading.beam, [
    [-0.2, "i saw a cat"],
    [-0.21, "i saw a bat"],
  ]);
  assert.equal(result[0].text, "i saw a bat");
  assert.equal(result.length, 3);
});
test("beam scores are relative within each model, even for long inputs", () => {
  const auto = [
    [-4000, "do not go"],
    [-4000.2, "do not leave"],
  ];
  const other = [[-0.1, "do not leave"]];
  const result = consensus(auto, other);
  assert.equal(result[0].text, "do not leave");
  assert.ok(result.every((r) => Number.isFinite(r.score)));
});
test("keep saved phrases, blank readings, and one-model fallbacks untouched", () => {
  for (const r of [
    { ...reading, phrase: "I saw a pat." },
    { ...reading, text: "" },
    { ...reading, beam: [] },
  ])
    assert.equal(combine(r, [[0, "new words"]]), r);
  for (const f of [null, [], [[0, ""]], [[NaN, "bad"]]])
    assert.equal(combine(reading, f), reading);
});
test("the other sentences keep both models' votes, likeliest first", () => {
  const { text, readings } = combine(reading, [
    [-0.2, "i saw a cat"],
    [-0.21, "i saw a bat"],
  ]);
  assert.equal(text, "i saw a bat");
  assert.deepEqual(
    readings.map((r) => r.text),
    ["i saw a bat", "i saw a cat", "i saw a pat"],
  );
  const chances = readings.map((r) => Math.exp(r.score));
  assert.ok(Math.abs(chances.reduce((a, b) => a + b) - 1) < 1e-9);
  assert.deepEqual(chances, chances.toSorted((a, b) => b - a));
});
test("a changed word is highlighted without borrowing a different word's training example", () => {
  const out = combine(reading, [[0, "i saw a bat"]]);
  assert.equal(out.text, "i saw a bat");
  assert.deepEqual(out.samples, [1, 2, 3, null]);
  assert.ok(out.unsure.includes(3));
  assert.ok(out.choices[3].includes("pat"));
  const longer = combine(reading, [[0, "i saw a flying bat"]]);
  assert.equal(
    longer.samples.every((v) => v === null),
    true,
  );
});
test("the video bridge preserves bytes across base64 chunks", () => {
  const pixels = Uint8Array.from({ length: 7744 * 30 }, (_, i) => i % 256);
  assert.deepEqual(
    Buffer.from(encodeVideo(pixels), "base64"),
    Buffer.from(pixels),
  );
});
test("if the local worker stops, keep the Auto-AVSR reading and disable FLARE", async () => {
  const calls = [];
  const handler = {
    async postMessage(value) {
      calls.push(value);
      if (value === "available" || value === "preference") return true;
      if (value === "ready") return "[]";
      throw Error("stopped");
    },
  };
  globalThis.window = { webkit: { messageHandlers: { flare: handler } } };
  try {
    const toggle = { parentElement: {} },
      status = {};
    const panel = flarePanel(toggle, status);
    await new Promise((resolve) => setImmediate(resolve));
    const pending = panel.read(new Uint8Array(7744));
    assert.ok(pending);
    assert.equal(await panel.finish(reading, pending), reading);
    assert.equal(toggle.checked, false);
    assert.equal(panel.read(new Uint8Array(7744)), null);
    assert.match(status.textContent, /unavailable/);
  } finally {
    delete globalThis.window;
  }
});

test("a saved opt-out skips loading the second model", async () => {
  const calls = [];
  globalThis.window = {
    webkit: {
      messageHandlers: {
        flare: {
          async postMessage(command) {
            calls.push(command);
            return command === "available";
          },
        },
      },
    },
  };
  try {
    const toggle = { parentElement: {} },
      status = {};
    const panel = flarePanel(toggle, status);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(panel.read(new Uint8Array(7744)), null);
    assert.deepEqual(calls, ["available", "preference"]);
    assert.equal(toggle.checked, false);
  } finally {
    delete globalThis.window;
  }
});

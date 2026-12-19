import test from "node:test";
import assert from "node:assert/strict";
import { phrases, lookalikes } from "./phrases.js";
import { nextPhrase, problem, trim } from "./practice-take.js";

const wordsIn = (group) =>
  new Set(
    phrases
      .filter((p) => p.group === group)
      .flatMap((p) => p.text.toLowerCase().match(/[a-z']+/g)),
  );
// Frames every `step` ms; the mouth opens and closes between two times.
const take = (length, from = 0, to = length, step = 40) =>
  Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => {
    const time = i * step;
    const moving = time >= from && time <= to;
    return { time, width: 0.6, gap: moving ? 0.1 + 0.1 * (i % 2) : 0.1 };
  });

test("phrases are unique and one in five is held back for testing", () => {
  assert.equal(phrases.length, 100);
  assert.equal(new Set(phrases.map((p) => p.text)).size, 100);
  assert.equal(new Set(phrases.map((p) => p.id)).size, 100);
  assert.equal(phrases.filter((p) => p.group === "test").length, 20);
  assert.ok(phrases.every((p) => /^p\d{3}$/.test(p.id)));
});

test("every lookalike word can be learned from the tuning phrases", () => {
  const tune = wordsIn("tune");
  for (const word of lookalikes.flat()) assert.ok(tune.has(word), word);
});

test("practice resumes at the first phrase without a recording", () => {
  assert.equal(nextPhrase([]).id, "p001");
  assert.equal(
    nextPhrase([{ id: "p001-1766100000000" }, { id: "p003-1766100000001" }]).id,
    "p002",
  );
  const all = phrases.map((p) => ({ id: p.id + "-1766100000000" }));
  assert.equal(nextPhrase(all).id, "p001");
  assert.equal(nextPhrase([...all, all[0]]).id, "p002");
});

test("trim keeps a short lead-in and the closing pause", () => {
  const frames = trim(take(6000, 2000, 4000));
  assert.ok(frames[0].time >= 1560 && frames[0].time <= 1680);
  // Movement counts for up to 220 ms after the lips settle, as it does live.
  assert.ok(frames.at(-1).time >= 4600 && frames.at(-1).time <= 4840);
});

test("unusable takes explain what to change", () => {
  assert.equal(problem(take(3000)), null);
  assert.match(problem([]), /see your mouth/i);
  assert.match(problem(take(3000, 9000, 9001)), /movement/i);
  const lost = take(3000).filter((f) => f.time < 1000 || f.time > 1500);
  assert.match(problem(lost), /lost your mouth/i);
  assert.match(problem(take(3000, 0, 3000, 66)), /light/i);
  assert.match(problem(take(13000)), /long/i);
});

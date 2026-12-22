import { test } from "node:test";
import assert from "node:assert/strict";
import { HeadSigns } from "./head.js";
import { ThumbSigns } from "./hand.js";
import { avoid, makeReview, startingWith, TYPING, WAIT, WATCH } from "./review.js";

// One caption on screen, with stand-ins for the camera models and the menu.
function setup({ on = true, words, real = {} } = {}) {
  const log = [];
  let head = null,
    hand = null;
  const panel = {
    isOpen: false,
    open(menu) {
      Object.assign(panel, { isOpen: true, menu });
    },
    openChoices(menu) {
      Object.assign(panel, { isOpen: true, menu });
    },
    openWords(menu) {
      Object.assign(panel, { isOpen: true, menu });
    },
    update: (options, busy) => panel.updates.push([options.map((o) => o.text), busy]),
    updates: [],
    close: () => (panel.isOpen = false),
    point: (at) => (panel.at = at),
  };
  const press = (name, ...args) => {
    panel.isOpen = false;
    panel.menu[name](...args);
  };
  const line = { text: "the vote went out" };
  const captions = {
    shown: () => "The vote went out.",
    words: () => words ?? [{ text: "vote", others: ["boat"] }],
    rewrite: (target, text, done) => {
      log.push(["rewrite", text]);
      done(text);
    },
  };
  const signs = (read) => ({ push: () => read(), reset() {} });
  const review = makeReview({
    panel,
    captions,
    enabled: () => on,
    fix: (key, text) => log.push(["fix", key, text]),
    drop: () => log.push(["drop"]),
    starting: async (key, starts) => {
      log.push(["starting", key, starts]);
      return [{ text: starts.trim() + " moat went out", score: -30 }];
    },
    say: () => {},
    hands: () => ({ detect: () => (log.push(["look"]), hand) }),
    pose: () => ({}),
    head: signs(() => head),
    thumbs: signs(() => hand && hand.thumb),
    ...real,
    pointer: { push: ({ hand }) => ({ visible: !!hand }), reset() {} },
  });
  const reading = {
    text: line.text,
    readings: [
      { text: "the vote went out", score: 0 },
      { text: "the boat went out", score: -1 },
    ],
  };
  return {
    log,
    panel,
    press,
    review,
    caption: () => review.caption(line, reading, 7),
    frame(time, signed = null, seen = null) {
      head = signed;
      hand = seen;
      return review.frame({ time, face: [], aspect: 1.5 });
    },
  };
}
const kinds = (log) => log.map(([kind]) => kind).filter((k) => k !== "look");

test("a shake opens the menu, a pick changes the caption and typed text", () => {
  const app = setup();
  app.caption();
  assert.equal(app.frame(1000), false);
  assert.equal(app.frame(2000, "no"), true);
  assert.equal(app.panel.menu.options[0].text, "the boat went out");
  assert.equal(app.frame(2100), true, "lip reading waits for the menu");
  app.press("onPick", "the boat went out");
  assert.deepEqual(app.log.filter(([k]) => k !== "look"), [
    ["drop"],
    ["rewrite", "the boat went out"],
    ["fix", 7, "the boat went out"],
  ]);
  assert.equal(app.frame(2200), false);
});

test("signs do nothing without a recent caption or when switched off", () => {
  const none = setup();
  none.frame(0, "no");
  const late = setup();
  late.caption();
  late.frame(0);
  late.frame(WATCH + 1, "no");
  const off = setup({ on: false });
  off.caption();
  off.frame(0, "no");
  for (const app of [none, late, off]) {
    assert.equal(app.panel.isOpen, false);
    assert.deepEqual(app.log.filter(([k]) => k !== "look"), []);
  }
  assert.deepEqual(none.log, [], "hands are not tracked either");
  assert.deepEqual(off.log, []);
});

test("a nod accepts the caption and ends the watch", () => {
  const app = setup();
  app.caption();
  app.frame(0, "yes");
  app.frame(1000, "no");
  assert.equal(app.panel.isOpen, false);
  assert.deepEqual(kinds(app.log), ["drop"]);
});

test("a thumb works like the head", () => {
  const app = setup();
  app.caption();
  app.frame(0, null, { thumb: "no" });
  assert.equal(app.panel.isOpen, true);
  app.frame(1000, null, { thumb: "yes" });
  assert.equal(app.panel.isOpen, false);
  assert.deepEqual(kinds(app.log), ["drop"]);
});

test("a second shake means none of these, and those are not offered next time", () => {
  const app = setup();
  app.caption();
  app.frame(0, "no");
  app.frame(1000, "no");
  assert.equal(app.panel.isOpen, false);
  assert.deepEqual(app.log.at(-1), ["fix", 7, ""]);
  const next = app.review.next({
    text: "the vote went out",
    unsure: [1],
    readings: ["the vote went out", "the boat went out", "the goat went out"].map(
      (text, i) => ({ text, score: -i }),
    ),
  });
  assert.equal(next.text, "the goat went out");
  // Only the very next phrase is a repeat.
  assert.equal(app.review.next({ text: "the vote went out" }).text, "the vote went out");
});

test("an unused menu closes by itself and keeps the caption", () => {
  const app = setup();
  app.caption();
  app.frame(0, "no");
  app.frame(WAIT - 100, null, {});
  assert.equal(app.frame(WAIT + 100), true, "a visible hand keeps it open");
  assert.equal(app.frame(2 * WAIT), false);
  assert.equal(app.panel.isOpen, false);
  assert.deepEqual(kinds(app.log), ["drop"]);
});

test("one wrong word can be chosen and replaced", () => {
  const app = setup({
    words: [
      { text: "the", others: [] },
      { text: "vote", others: ["boat", "note"] },
      { text: "went", others: [] },
      { text: "out", others: [] },
    ],
  });
  app.caption();
  app.frame(0, "no");
  app.press("onWord");
  assert.deepEqual(app.panel.menu.words, ["the", "vote", "went", "out"]);
  app.press("onPick", 1);
  assert.deepEqual(
    app.panel.menu.options.map((o) => o.text),
    ["the boat went out", "the note went out"],
  );
  assert.deepEqual(app.panel.menu.options[0].parts.filter((p) => p.changed).length, 1);
});

test("avoid keeps the reading when every sentence was turned down", () => {
  const reading = { text: "a", readings: [{ text: "a" }, { text: "b" }] };
  assert.equal(avoid(reading, ["A.", "b"]).text, "a");
  assert.equal(avoid(reading, ["A."]).text, "b");
});

test("a wrong word is also offered what the other sentences had there", () => {
  const app = setup({
    words: ["The", "vote", "went", "out."].map((text) => ({ text, others: [] })),
  });
  app.caption();
  app.frame(0, "no");
  app.press("onWord");
  app.press("onPick", 1);
  assert.deepEqual(app.panel.menu.options.map((o) => o.text), ["The boat went out."]);
});

test("a long shake opens the menu and does not count twice", () => {
  const yaw = (t) => 16 * Math.sin((t / 1000) * 2 * Math.PI * 2);
  let now = 0;
  const app = setup({
    real: { head: new HeadSigns(), pose: () => ({ yaw: yaw(now), pitch: 0, roll: 0 }) },
  });
  app.caption();
  for (; now < 4000; now += 40) app.frame(now);
  assert.equal(app.panel.isOpen, true);
  assert.deepEqual(kinds(app.log), ["drop"]);
});

test("a thumb held down opens the menu and does not count twice", () => {
  // A fist with the thumb pointing down, as 21 points.
  const at = (x, y) => ({ x, y, z: 0 });
  const finger = (y) => [at(0.5, y), at(0.4, y), at(0.44, y), at(0.49, y)];
  const down = [
    at(0.65, 0.4),
    at(0.6, 0.45), at(0.56, 0.52), at(0.56, 0.62), at(0.56, 0.72),
    ...finger(0.45), ...finger(0.41), ...finger(0.37), ...finger(0.33),
  ];
  const app = setup({ real: { thumbs: new ThumbSigns() } });
  app.caption();
  for (let t = 0; t < 4000; t += 40) app.frame(t, null, down);
  assert.equal(app.panel.isOpen, true);
  assert.deepEqual(kinds(app.log), ["drop"]);
});

test("a command waits for a yes, and no answer means no", () => {
  const ask = () => {
    const app = setup();
    app.review.choose({
      heading: "Do this?",
      shown: "open browser",
      options: ["Open the web browser", "Search for browser"],
      onPick: (at) => app.log.push(["did", at]),
      onAgain: () => app.log.push(["again"]),
    });
    assert.equal(app.frame(0), true);
    return app;
  };
  const nod = ask();
  assert.equal(nod.frame(40, "yes"), true);
  assert.deepEqual(kinds(nod.log), ["did"]);
  assert.equal(nod.panel.isOpen, false);
  assert.equal(nod.frame(80, "yes"), false);

  const shake = ask();
  shake.frame(40, "no");
  assert.deepEqual(kinds(shake.log), ["again"]);

  const second = ask();
  second.press("onPick", 1);
  assert.deepEqual(second.log.filter(([kind]) => kind === "did"), [["did", 1]]);

  const idle = ask();
  assert.equal(idle.frame(WAIT + 1), false);
  assert.equal(idle.panel.isOpen, false);
  assert.deepEqual(kinds(idle.log), []);
});

test("typing the start narrows the menu, then reads the lips again", async () => {
  const app = setup();
  app.caption();
  app.frame(0);
  app.frame(100, "no");
  const { onType } = app.panel.menu;
  const waiting = onType("The B");
  assert.deepEqual(app.panel.updates, [[["the boat went out"], true]]);
  await waiting;
  assert.deepEqual(app.log.filter(([k]) => k === "starting"), [["starting", 7, "the b"]]);
  assert.deepEqual(app.panel.updates.at(-1), [
    ["the boat went out", "the b moat went out"],
    false,
  ]);
  // Looking down at the keys, or a hand near them, changes nothing.
  const before = app.log.length;
  for (const sign of ["yes", "no"]) assert.equal(app.frame(200, sign, {}), true);
  assert.equal(app.log.length, before);
  assert.equal(app.panel.isOpen, true);
  assert.equal(app.frame(200 + WAIT + 1), true);
  // An older answer must not replace a newer one.
  const old = onType("the v"),
    latest = onType("");
  await Promise.all([old, latest]);
  assert.deepEqual(app.panel.updates.at(-1), [["the boat went out"], false]);
  await onType("the");
  app.frame(20000);
  assert.equal(app.frame(20000 + TYPING + 1), false);
  assert.equal(app.panel.isOpen, false);
});
test("an answer that comes after the menu closed is ignored", async () => {
  const app = setup();
  app.caption();
  app.frame(0, "no");
  const late = app.panel.menu.onType("a");
  const count = app.panel.updates.length;
  app.press("onPick", "the boat went out");
  await late;
  assert.equal(app.panel.updates.length, count);
});
test("known and new sentences are ranked together", () => {
  const known = [
    { text: "a cat", score: -1 },
    { text: "the cat", score: -2 },
  ];
  assert.deepEqual(
    startingWith("the", known, [
      { text: "the hat", score: -40 },
      { text: "the cat", score: -41 },
    ]).map(({ text }) => text),
    ["the cat", "the hat"],
  );
  assert.deepEqual(startingWith("the ", [{ text: "then", score: 0 }]), []);
  assert.equal(startingWith("the cat ", known)[0].text, "the cat");
});

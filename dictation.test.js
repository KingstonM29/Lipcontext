import { test } from "node:test";
import assert from "node:assert/strict";
import { dictation } from "./dictation.js";

test("insert a final only once and keep list items after a slower earlier caption", () => {
  const inserted = [];
  const typing = dictation((kind, data) => {
    if (kind === "finish") inserted.push(data);
  });
  const first = typing.begin(),
    second = typing.begin();
  typing.finish(second, "• Milk\n• Bread", true);
  assert.deepEqual(inserted, []);
  typing.finish(first, "What I need", false);
  typing.finish(first, "Repeated", false);
  assert.deepEqual(inserted, [
    { id: first, text: "What I need", list: false },
    { id: second, text: "• Milk\n• Bread", list: true },
  ]);
});
test("old captions cannot return after reset", () => {
  const sent = [];
  const typing = dictation((kind) => sent.push(kind));
  const old = typing.begin();
  typing.clear();
  typing.finish(old, "Too late", false);
  const next = typing.begin();
  typing.finish(next, "New", false);
  assert.deepEqual(sent, ["begin", "reset", "begin", "finish"]);
});
test("a fix replaces typed text once it has been sent", () => {
  const sent = [];
  const typing = dictation((kind, data) => sent.push([kind, data]));
  const first = typing.begin(),
    second = typing.begin();
  typing.finish(second, "Send the vote", false);
  typing.fix(second, "Send the boat"); // Still waiting for the first phrase
  typing.finish(first, "Hello", false);
  assert.deepEqual(sent.slice(2), [
    ["finish", { id: first, text: "Hello", list: false }],
    ["finish", { id: second, text: "Send the boat", list: false }],
  ]);
  typing.fix(second, "Send the coat");
  assert.deepEqual(sent.at(-1), ["fix", { id: second, text: "Send the coat" }]);
});
test("a fix after a reset is ignored", () => {
  const sent = [];
  const typing = dictation((kind) => sent.push(kind));
  const key = typing.begin();
  typing.finish(key, "Hello", false);
  typing.clear();
  typing.fix(key, "Goodbye");
  assert.deepEqual(sent, ["begin", "finish", "reset"]);
});
test("an empty phrase after the caption does not block its fix", () => {
  const sent = [];
  const typing = dictation((kind, data) => sent.push([kind, data]));
  const first = typing.begin(),
    shake = typing.begin();
  typing.finish(first, "Hello", false);
  typing.finish(shake, "", false);
  typing.fix(first, "Yellow");
  assert.deepEqual(sent.at(-1), ["fix", { id: first, text: "Yellow" }]);
});

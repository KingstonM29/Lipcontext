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

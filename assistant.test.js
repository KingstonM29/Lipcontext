import { test } from "node:test";
import assert from "node:assert/strict";
import {
  captionRequest, commandRequest, cost, offer, readCaption, readCommands, readReply, words,
} from "./assistant.js";
import { answers } from "./answers.js";

const reading = {
  text: "the vote went out",
  readings: [
    { text: "the vote went out", score: -1.234567 },
    { text: "the boat went out", score: -2 },
  ],
};
const said = (value, stop_reason = "end_turn") => ({
  stop_reason,
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text: "Let me look." },
    { type: "text", text: JSON.stringify(value) },
  ],
});

test("a request holds only words and scores", () => {
  const body = captionRequest({ ...reading, samples: [[1, 2]] }, "The vote went out.", ["We were at the harbor."]);
  const sent = JSON.parse(body.messages[0].content);
  assert.deepEqual(Object.keys(sent), ["earlier_captions", "current_caption", "candidates"]);
  assert.deepEqual(sent.candidates[0], { text: "the vote went out", score: -1.23 });
  assert.equal(body.tools, undefined);
  assert.equal(commandRequest(reading).tools[0].max_uses, 1);
  assert.equal(JSON.parse(commandRequest({ text: "hi" }).messages[0].content).candidates.length, 1);
});
test("at most 20 sentences are sent", () => {
  const readings = Array.from({ length: 40 }, (_, i) => ({ text: "word " + i, score: -i }));
  assert.equal(JSON.parse(commandRequest({ readings }).messages[0].content).candidates.length, 20);
});
test("every schema object is closed and lists all its keys", () => {
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "object") {
      assert.equal(node.additionalProperties, false);
      assert.deepEqual(node.required, Object.keys(node.properties));
    }
    Object.values(node).forEach(visit);
  };
  for (const body of [captionRequest(reading, "", []), commandRequest(reading)])
    visit(body.output_config.format.schema);
});
test("only a finished answer counts, and the last text is the answer", () => {
  assert.deepEqual(readReply(said({ a: 1 })), { a: 1 });
  for (const stop of ["refusal", "max_tokens", "pause_turn", "schema_enforcement_failed"])
    assert.equal(readReply(said({ a: 1 }, stop)), null);
  for (const bad of [null, {}, { stop_reason: "end_turn", content: [] }, { stop_reason: "end_turn", content: [{ type: "text", text: "{" }] }])
    assert.equal(readReply(bad), null);
});
test("a caption comes back as plain words", () => {
  assert.equal(words("It’s well-known, OK?\n"), "it's well known ok");
  assert.deepEqual(
    readCaption(said({ text: "The boat went out.", sure: true, others: ["the boat went out", "The goat!", 7, "", "a", "b"] })),
    { text: "the boat went out", sure: true, others: ["the goat", "a"] },
  );
  assert.equal(readCaption(said({ text: "…", sure: true, others: [] })), null);
  assert.equal(readCaption(said({ text: "a boat", sure: "yes" })).sure, false);
});
test("only the three known commands come through", () => {
  assert.deepEqual(
    readCommands(said({ commands: [
      { action: "shell", text: "rm" }, { action: "constructor", text: "x" }, null,
      { action: "search", text: " pizza\nnear me " }, { action: "search", text: "" },
      { action: "browser", text: "https://bad.example" }, { action: "browser", text: "" },
      { action: "song", text: "Yesterday by The Beatles" },
    ].filter(Boolean) })),
    [
      { action: "search", text: "pizza near me", label: "Search for pizza near me" },
      { action: "browser", text: "", label: "Open the web browser" },
      { action: "song", text: "Yesterday by The Beatles", label: "Find the song Yesterday by The Beatles" },
    ],
  );
  assert.deepEqual(readCommands(said({ commands: "no" })), []);
  assert.deepEqual(readCommands(said({}, "refusal")), []);
});
test("Claude's sentences are offered first after a head shake", () => {
  const own = structuredClone(reading);
  offer(own, ["the goat went out", "the boat went out"]);
  const menu = answers(own, "The vote went out.").map(({ text }) => text);
  assert.equal(menu[0], "the goat went out");
  assert.ok(menu.includes("the boat went out"));
  assert.equal(own.readings.length, 3);
});
test("the running cost counts input and output", () => {
  assert.equal(cost({ input_tokens: 1000, output_tokens: 200 }), 0.008);
  assert.equal(cost(undefined), 0);
});

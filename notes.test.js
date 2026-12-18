import { test } from "node:test";
import assert from "node:assert/strict";
import { note, formatWords } from "./notes.js";
test("a shopping cue can precede the items in another segment", () => {
  const heading = note("add these to what i need");
  assert.equal(heading.text, "What I need");
  const list = note("lettuce tomatoes onion", heading.continues);
  assert.equal(list.text, "• Lettuce\n• Tomatoes\n• Onion");
  assert.deepEqual(note("end list", list.continues), {
    text: "",
    continues: false,
  });
});
test("automatic grocery bullets and compound items", () => {
  assert.equal(
    note("lettuce tomatoes onion").text,
    "• Lettuce\n• Tomatoes\n• Onion",
  );
  assert.equal(
    note("i need lettuce tomatoes and onion").text,
    "What I need\n• Lettuce\n• Tomatoes\n• Onion",
  );
  assert.equal(
    note("shopping list two bags of rice olive oil green beans and red onion")
      .text,
    "What I need\n• Two bags of rice\n• Olive oil\n• Green beans\n• Red onion",
  );
  assert.equal(note("i like lettuce tomatoes and onion"), null);
  assert.equal(note("i need your help"), null);
});
test("manual lists keep tasks together", () => {
  assert.equal(
    note("call mom and pay rent then walk the dog", true).text,
    "• Call mom\n• Pay rent\n• Walk the dog",
  );
});
test("punctuation supports questions, commas, new sentences and drafts", () => {
  assert.equal(
    formatWords("what do you need", ["OU", "?U", "OO", "?O"]).join(" "),
    "What do you need?",
  );
  assert.equal(
    formatWords("yes i can", [",U", "OU", ".O"]).join(" "),
    "Yes, I can.",
  );
  assert.equal(
    formatWords("i went home it was raining", [
      "OU",
      "OO",
      ".O",
      "OU",
      "OO",
      ".O",
    ]).join(" "),
    "I went home. It was raining.",
  );
  assert.equal(formatWords("i went", [], false).join(" "), "I went");
});

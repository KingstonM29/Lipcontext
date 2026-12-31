import test from "node:test";
import assert from "node:assert/strict";
import { env } from "@huggingface/transformers";

test("the language model is not copied into the browser cache", async () => {
  // Node has no Cache API, so turn the setting on as a browser would.
  env.useBrowserCache = true;
  await import("./language.js");
  assert.equal(env.useBrowserCache, false);
});

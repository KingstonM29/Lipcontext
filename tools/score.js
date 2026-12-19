// Score saved clips with the app's own decoding code.
// npm run score -- [folder] [--part tune|test] [--limit 50]
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { alternatives, beamSearch } from "../candidates.js";
import { readClips } from "../clips.js";
import { correct } from "../context.js";
import { predict } from "../language.js";
import { errors, summarize } from "../score.js";
import {
  caption,
  FEATURES,
  loadSentence,
  showFeatures,
} from "../sentence-model.js";
import { decode, PIXELS, resample, SIDE } from "../speech.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { part: { type: "string" }, limit: { type: "string" } },
});
const dir =
  positionals[0] ??
  join(homedir(), "Library/Application Support/Lipcontext/practice");
const clips = readClips(dir)
  .filter((clip) => !values.part || clip.group === values.part)
  .slice(0, Number(values.limit ?? Infinity));
if (!clips.length) throw Error("No clips in part " + values.part);

const ort = createRequire(import.meta.url)("onnxruntime-node");
const models = new URL("../public/models/", import.meta.url).pathname;
const model = models + "speech/";
const tokens = JSON.parse(readFileSync(model + "tokens.json", "utf8"));
const session = await ort.InferenceSession.create(
  showFeatures(readFileSync(model + "lipread_ctc.int8.onnx")),
);
const sentence = await loadSentence(ort, async (name) =>
  readFileSync(models + "sentence/" + name),
);
const score = (sentence, words) => predict(sentence, words, true);
const original = [],
  context = [],
  whole = [],
  final = [],
  rows = [];
for (const clip of clips) {
  const pixels = resample(clip.frames);
  const video = new ort.Tensor(
    "float32",
    Float32Array.from(pixels, (v) => (v / 255 - 0.421) / 0.165),
    [1, 1, pixels.length / PIXELS, SIDE, SIDE],
  );
  const { log_probs, [FEATURES]: features } = await session.run({ video });
  const text = decode(log_probs.data, tokens);
  const slots = text
    ? alternatives(text, beamSearch(log_probs.data, tokens))
    : [];
  const revised = await correct({ text, slots }, score);
  const reading = text
    ? caption(
        await sentence({
          visual: log_probs.data,
          features: features.data,
          tokens,
        }),
      )
    : { text, slots: [] };
  const finished = await correct(reading, score);
  whole.push(errors(clip.text, reading.text));
  final.push(errors(clip.text, finished));
  original.push(errors(clip.text, text));
  context.push(errors(clip.text, revised));
  rows.push({ clip, revised: finished, ...final.at(-1) });
  if (process.stderr.isTTY)
    process.stderr.write(`\r${rows.length} of ${clips.length}`);
}
if (process.stderr.isTTY) process.stderr.write("\n");
console.log("Worst sentences");
for (const row of rows
  .sort((a, b) => b.errors / b.words - a.errors / a.words)
  .slice(0, 10))
  console.log(
    `  ${row.errors}/${row.words}  ${row.clip.text}\n        read as: ${row.revised || "(nothing)"}`,
  );
for (const [name, results] of [
  ["Quick draft", original],
  ["Quick draft with context", context],
  ["Whole sentence", whole],
  ["Whole sentence with context (used for final text)", final],
]) {
  const { wer, low, high, clips } = summarize(results);
  console.log(
    `${name}: ${wer.toFixed(1)}% of words wrong (likely ${low.toFixed(1)} to ${high.toFixed(1)}), ${clips} clips`,
  );
}

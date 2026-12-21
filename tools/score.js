// Score saved clips with the app's own decoding code.
// npm run score -- [folder] [--part tune|test] [--limit 50]
import { combine } from "../consensus.js";
import { flareReader } from "./flare-reader.js";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { alternatives, beamSearch } from "../candidates.js";
import { readClips } from "../clips.js";
import { correct } from "../context.js";
import { predict } from "../language.js";
import { align } from "../choices.js";
import { Examples, personalize, signatures } from "../personal.js";
import { errors, normalize, summarize } from "../score.js";
import {
  caption,
  FEATURES,
  loadSentence,
  showFeatures,
} from "../sentence-model.js";
import { findPhrase, makeBook } from "../phrasebook.js";
import { decode, PIXELS, resample, SIDE } from "../speech.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    personal: { type: "boolean" },
    flare: { type: "boolean" },
    part: { type: "string" },
    limit: { type: "string" },
  },
});
if (values.flare && values.personal)
  throw Error("Run --flare and --personal separately.");
const dir =
  positionals[0] ??
  join(homedir(), "Library/Application Support/Lipcontext/practice");
const all = readClips(dir);
const limit = Number(values.limit ?? Infinity);
const select = (part) =>
  all.filter((c) => !part || c.group === part).slice(0, limit);
if (values.personal && values.part)
  throw Error(
    "--personal uses tune for learning and test for comparison. Omit --part.",
  );
const training = values.personal ? select("tune") : [];
const clips = select(values.personal ? "test" : values.part);
if (values.personal && (!training.length || !clips.length))
  throw Error("Keep both tune and test clips in Practice first.");
const examples = new Examples();
const personal = [];
let changes = 0,
  helped = 0,
  hurt = 0;
if (!clips.length) throw Error("No clips in part " + values.part);

const ort = createRequire(import.meta.url)("onnxruntime-node");
const models = new URL("../public/models/", import.meta.url).pathname;
const model = models + "speech/";
const tokens = JSON.parse(readFileSync(model + "tokens.json", "utf8"));
// Match the thread count used in the paired FLARE comparison.
const options = values.flare ? { intraOpNumThreads: 3 } : {};
const session = await ort.InferenceSession.create(
  showFeatures(readFileSync(model + "lipread_ctc.int8.onnx")),
  options,
);
const sentence = await loadSentence(
  ort,
  async (name) => readFileSync(models + "sentence/" + name),
  options,
);
const score = (sentence, words) => predict(sentence, words, true);
// Phrase matching is scored twice: with every sentence saved, then with the
// right one left out, when any match is a mistake.
const book =
  values.personal || values.flare
    ? []
    : makeBook([...new Set(clips.map((clip) => clip.text))], tokens);
let mistaken = 0,
  matched = 0;
const original = [],
  listed = [],
  context = [],
  whole = [],
  final = [],
  rows = [];
const flare = values.flare ? flareReader() : null;
const second = [],
  combined = [];
try {
  for (const clip of [...training, ...clips]) {
    const pixels = resample(clip.frames);
    const video = new ort.Tensor(
      "float32",
      Float32Array.from(pixels, (v) => (v / 255 - 0.421) / 0.165),
      [1, 1, pixels.length / PIXELS, SIDE, SIDE],
    );
    const { log_probs, [FEATURES]: features } = await session.run({ video });
    const text = decode(log_probs.data, tokens);
    const input = { visual: log_probs.data, features: features.data, tokens };
    const paths = text ? await sentence(input) : [];
    const reading = caption(paths);
    const samples = values.personal ? signatures(input, paths[0]) : [];
    if (values.personal && clip.group === "tune") {
      const words = reading.text.split(" ");
      const labels = align(words, normalize(clip.text).split(" "));
      samples.forEach((sample, i) => {
        if (labels[i]) examples.teach(null, labels[i], sample, words[i]);
      });
      continue;
    }
    const slots = text
      ? alternatives(text, beamSearch(log_probs.data, tokens))
      : [];
    const revised = await correct({ text, slots }, score);
    const finished = await correct(reading, score);
    if (values.personal) {
      const { suggestions } = examples.suggest(reading, samples);
      const adjusted = personalize(reading.text, finished, suggestions);
      personal.push(errors(clip.text, adjusted));
      if (adjusted !== finished) {
        changes++;
        const delta =
          personal.at(-1).errors - errors(clip.text, finished).errors;
        if (delta < 0) helped++;
        if (delta > 0) hurt++;
      }
    } else if (flare) {
      const other = await flare.read(pixels);
      second.push(errors(clip.text, other[0]?.[1] ?? ""));
      reading.beam = paths.map(({ words, score }) => [
        score,
        words.map((w) => w.word).join(" "),
      ]);
      const candidate = combine(reading, other);
      const adjusted =
        candidate.text === reading.text
          ? finished
          : await correct(candidate, score);
      combined.push(errors(clip.text, adjusted));
      if (adjusted !== finished) {
        changes++;
        const delta =
          combined.at(-1).errors - errors(clip.text, finished).errors;
        if (delta < 0) helped++;
        if (delta > 0) hurt++;
      }
    } else {
      const free = beamSearch(log_probs.data, tokens, 40)[0].score;
      const pick = (from) =>
        text ? findPhrase(log_probs.data, tokens.length, from, free) : null;
      const phrase = pick(book);
      if (phrase) matched++;
      if (pick(book.filter((entry) => entry.text !== clip.text))) mistaken++;
      listed.push(errors(clip.text, phrase ?? finished));
    }
    whole.push(errors(clip.text, reading.text));
    final.push(errors(clip.text, finished));
    original.push(errors(clip.text, text));
    context.push(errors(clip.text, revised));
    rows.push({ clip, revised: finished, ...final.at(-1) });
    if (process.stderr.isTTY)
      process.stderr.write(`\r${rows.length} of ${clips.length}`);
  }
} finally {
  flare?.close();
}
if (process.stderr.isTTY) process.stderr.write("\n");
console.log(flare ? "Worst Auto-AVSR sentences" : "Worst sentences");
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
  ["Auto-AVSR whole sentence with context", final],
  ...(flare
    ? [
        ["FLARE Large alone", second],
        ["Both models with context", combined],
      ]
    : [
        values.personal
          ? ["With personal examples", personal]
          : ["With every sentence saved in Your phrases", listed],
      ]),
]) {
  const { wer, low, high, clips } = summarize(results);
  console.log(
    `${name}: ${wer.toFixed(1)}% of words wrong (likely ${low.toFixed(1)} to ${high.toFixed(1)}), ${clips} clips`,
  );
}
if (values.personal)
  console.log(
    `Learned from ${training.length} tune clips (${examples.items.length} word examples retained). Changed ${changes} test clips, helped ${helped}, hurt ${hurt}.`,
  );
else if (flare) {
  const reduction = summarize(
    final.map((baseline, i) => ({
      words: baseline.words,
      errors: baseline.errors - combined[i].errors,
    })),
    10000,
  );
  console.log(`Changed ${changes} captions, helped ${helped}, hurt ${hurt}.`);
  console.log(
    `Word error reduction: ${reduction.wer.toFixed(1)} percentage points (paired bootstrap interval ${reduction.low.toFixed(1)} to ${reduction.high.toFixed(1)}).`,
  );
} else
  console.log(
    `Your phrases: ${matched} of ${clips.length} matched. With the right sentence left out, ${mistaken} of ${clips.length} matched by mistake.`,
  );

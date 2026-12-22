import * as ort from "onnxruntime-web/wasm";
import { beamSearch, alternatives } from "./candidates.js";
import {
  caption,
  FEATURES,
  loadSentence,
  showFeatures,
} from "./sentence-model.js";
import { asCaption, findPhrase, makeBook } from "./phrasebook.js";
import { signatures } from "./personal.js";
import { decode, PIXELS, SIDE } from "./speech.js";
ort.env.wasm.wasmPaths = self.location.origin + "/wasm/";
ort.env.wasm.numThreads = self.crossOriginIsolated
  ? Math.min(3, navigator.hardwareConcurrency || 1)
  : 1;
let session, tokens, sentence;
let book = [];
async function load(path) {
  const reply = await fetch("/models/" + path);
  if (!reply.ok) throw Error("Missing " + path);
  return new Uint8Array(await reply.arrayBuffer());
}
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      const options = { executionProviders: ["wasm"] };
      tokens = await (await fetch("/models/speech/tokens.json")).json();
      session = await ort.InferenceSession.create(
        showFeatures(await load("speech/lipread_ctc.int8.onnx")),
        options,
      );
      // Quick drafts still work if the sentence reader cannot load.
      try {
        sentence = await loadSentence(
          ort,
          (name) => load("sentence/" + name),
          options,
        );
      } catch (e) {
        console.warn("Sentence reader unavailable", e);
      }
      self.postMessage({ ready: true, sentence: !!sentence });
      return;
    }
    if (data.phrases) {
      book = makeBook(data.phrases, tokens);
      return;
    }
    const { pixels } = data;
    const start = performance.now();
    const values = Float32Array.from(pixels, (v) => (v / 255 - 0.421) / 0.165);
    const video = new ort.Tensor("float32", values, [
      1,
      1,
      pixels.length / PIXELS,
      SIDE,
      SIDE,
    ]);
    const { log_probs, [FEATURES]: features } = await session.run({ video });
    const visual = log_probs.data;
    let result = { text: decode(visual, tokens), slots: [], unsure: [] };
    // Drafts stay quick. A finished phrase is read again as a whole sentence.
    // The self-test reads a blank clip, which has no draft.
    const readable = result.text || data.check;
    let paths, spellings;
    if (data.final && data.context && sentence && readable) {
      paths = await sentence({ visual, features: features.data, tokens });
      spellings = beamSearch(visual, tokens, 40);
      result = caption(paths, spellings);
      if (data.combine)
        result.beam = paths.map(({ score, words }) => [
          score,
          words.map((w) => w.word).join(" "),
        ]);
    } else if (data.context && result.text)
      result.slots = alternatives(result.text, beamSearch(visual, tokens));
    if (data.final && result.text && !data.check) {
      spellings ??= beamSearch(visual, tokens, 40);
      result.readings ??= spellings;
      const [free] = spellings;
      const phrase = findPhrase(visual, tokens.length, book, free.score);
      if (phrase) result = asCaption(phrase, result);
    }
    if (paths?.length && data.motion && !result.phrase)
      result.samples = signatures(
        { visual, features: features.data, tokens, motion: data.motion },
        paths[0],
      );
    for (const tensor of [video, log_probs, features]) tensor.dispose();
    self.postMessage({
      ...result,
      ms: Math.round(performance.now() - start),
      threads: ort.env.wasm.numThreads,
    });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

// Run the sentence decoder and language model. ort and load are passed in so
// the app and the scoring tool use the same code.
import { alternatives } from "./candidates.js";
import { choices } from "./choices.js";
import { search, words } from "./sentence.js";

export const FEATURES = "/encoder/after_norm/LayerNormalization_output_0";

// The visual model only outputs letters. The decoder also needs the features
// behind them, so list them as a second output. Protobuf messages merge when
// joined, which leaves the checked download unchanged.
export function showFeatures(model) {
  const field = (id, bytes) => [(id << 3) | 2, bytes.length, ...bytes];
  const name = field(1, [...new TextEncoder().encode(FEATURES)]);
  const type = field(2, field(1, [8, 1])); // A float tensor
  const extra = field(7, field(12, [...name, ...type]));
  const out = new Uint8Array(model.length + extra.length);
  out.set(model);
  out.set(extra, model.length);
  return out;
}

// On the tuning clips this marks 22% of words and catches 56% of the wrong ones.
const DOUBT = 0.6;

// spellings are the quick reader's paths. They only add choices for fixing a
// word by hand: on the tuning clips the right word is offered more often.
export function caption(readings, spellings = []) {
  const paths = readings.map(({ score, words }) => ({
    score: Math.round(score * 1000) / 1000,
    text: words.map((w) => w.word).join(" "),
  }));
  const text = paths[0]?.text ?? "";
  const spelled = spellings.map((path) => ({
    text: path.text,
    score: paths[0]?.score - 1 + path.score - spellings[0].score,
  }));
  return {
    text,
    choices: paths.length ? choices([...paths, ...spelled]) : [],
    slots: alternatives(text, paths).map(({ index, options }) => ({
      index,
      options: options.map(({ word, gap }) => ({
        word,
        gap: Math.round(gap * 1000) / 1000,
      })),
    })),
    unsure: (readings[0]?.words ?? []).flatMap(({ sure }, i) =>
      sure < DOUBT ? [i] : [],
    ),
    readings: paths,
  };
}

// Remembers the words each beam has read so far.
function memoryOf(ort, session, layers, heads, rest) {
  const empty = () => new ort.Tensor("float32", [], [layers, 1, heads, 0, 64]);
  let past = { past_k: empty(), past_v: empty() };
  const clear = () => {
    past.past_k.dispose();
    past.past_v.dispose();
  };
  return {
    clear,
    async step(ids, parents) {
      const whole = (list) =>
        new ort.Tensor("int64", BigInt64Array.from(list, BigInt), [list.length]);
      const out = await session.run({
        tokens: whole(ids),
        parents: whole(parents),
        ...past,
        ...rest,
      });
      clear();
      past = { past_k: out.next_k, past_v: out.next_v };
      return out.scores.data;
    },
  };
}

export async function loadSentence(ort, load, options) {
  const open = async (name) =>
    ort.InferenceSession.create(await load(name + ".onnx"), {
      ...options,
      externalData: [{ path: name + ".bin", data: await load(name + ".bin") }],
    });
  const memory = await open("memory");
  const decoder = await open("decoder");
  const language = await open("language");
  return async ({ visual, features, tokens, ...settings }) => {
    if (!visual.length) return [];
    const size = tokens.length;
    const seen = await memory.run({
      features: new ort.Tensor("float32", features, [
        1,
        visual.length / size,
        768,
      ]),
    });
    const eyes = memoryOf(ort, decoder, 6, 12, seen);
    const ears = memoryOf(ort, language, 16, 8, {});
    try {
      const found = await search({
        visual,
        size,
        tokens,
        decoder: eyes.step,
        language: settings.languageWeight === 0 ? undefined : ears.step,
        ...settings,
      });
      return found.map((path) => ({
        ids: path.ids,
        score: path.score,
        words: words(path, tokens),
      }));
    } finally {
      eyes.clear();
      ears.clear();
      seen.memory_k.dispose();
      seen.memory_v.dispose();
    }
  };
}

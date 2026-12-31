import {
  env,
  AutoTokenizer,
  AutoModelForMaskedLM,
} from "@huggingface/transformers";
env.allowRemoteModels = false;
env.allowLocalModels = true;
// These files are already on disk. The Mac app gets a new port each launch, so
// the browser cache would save another 106 MB copy of the model every time.
env.useBrowserCache = false;
// The scoring command loads the same model files in Node.
const browser = typeof location !== "undefined";
if (browser) {
  env.backends.onnx.wasm.wasmPaths = location.origin + "/wasm/";
  env.backends.onnx.wasm.numThreads = 1;
} else
  env.localModelPath = new URL(
    /* @vite-ignore */ "./public/models/",
    import.meta.url,
  ).pathname;
const id = "Xenova/bert-base-uncased";
let tokenizer, model;
export async function prepare() {
  tokenizer ??= await AutoTokenizer.from_pretrained(id);
  model ??= await AutoModelForMaskedLM.from_pretrained(id, {
    dtype: "q8",
    device: browser ? "wasm" : "cpu",
  });
}
export async function predict(sentence, words, skipUnsupported = false) {
  await prepare();
  const candidates = [];
  for (const word of words) {
    const tokens = tokenizer.encode(word, { add_special_tokens: false });
    if (tokens.length !== 1 || tokens[0] === tokenizer.unk_token_id) {
      if (skipUnsupported) continue;
      throw Error("Choose a simpler single word instead of “" + word + "”.");
    }
    candidates.push([word, tokens[0]]);
  }
  if (
    skipUnsupported &&
    (candidates.length < 2 || candidates[0][0] !== words[0])
  )
    return {};
  const input = tokenizer(sentence.replace("_", " [MASK] "));
  const position = Array.from(input.input_ids.data, Number).indexOf(
    tokenizer.mask_token_id,
  );
  if (position < 0) throw Error("Missing mask token.");
  const { logits } = await model(input);
  const scores = Object.fromEntries(
    candidates.map(([word, i]) => [
      word,
      logits.data[position * logits.dims[2] + i],
    ]),
  );
  logits.dispose();
  return scores;
}

// The restoration checkpoint uses the same uncased WordPiece vocabulary.
// Labels apply to the first subtoken of each whitespace-delimited word.
export function wordPieces(words) {
  const [cls, sep] = tokenizer.encode("");
  const input = [cls],
    positions = [];
  for (const word of words) {
    positions.push(input.length);
    input.push(...tokenizer.encode(word, { add_special_tokens: false }));
  }
  input.push(sep);
  return { input, positions };
}

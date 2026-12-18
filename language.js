import {
  env,
  AutoTokenizer,
  AutoModelForMaskedLM,
} from "@huggingface/transformers";
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.backends.onnx.wasm.wasmPaths = location.origin + "/wasm/";
env.backends.onnx.wasm.numThreads = 1;
const id = "Xenova/bert-base-uncased";
let tokenizer, model;
export async function predict(sentence, words) {
  tokenizer ??= await AutoTokenizer.from_pretrained(id);
  const ids = words.map((word) => {
    const tokens = tokenizer.encode(word, { add_special_tokens: false });
    if (tokens.length !== 1 || tokens[0] === tokenizer.unk_token_id)
      throw Error("Choose a simpler single word instead of “" + word + "”.");
    return tokens[0];
  });
  model ??= await AutoModelForMaskedLM.from_pretrained(id, {
    dtype: "q8",
    device: "wasm",
  });
  const input = tokenizer(sentence.replace("_", " [MASK] "));
  const position = Array.from(input.input_ids.data, Number).indexOf(
    tokenizer.mask_token_id,
  );
  if (position < 0) throw Error("Missing mask token.");
  const { logits } = await model(input);
  return Object.fromEntries(
    words.map((w, i) => [w, logits.data[position * logits.dims[2] + ids[i]]]),
  );
}

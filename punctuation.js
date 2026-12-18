import * as ort from "onnxruntime-web/wasm";
import { wordPieces } from "./language.js";
ort.env.wasm.wasmPaths = self.location.origin + "/wasm/";
ort.env.wasm.numThreads = 1;
let model;
const labels = [
  "OU",
  "OO",
  ".O",
  "!O",
  ",O",
  ".U",
  "!U",
  ",U",
  ":O",
  ";O",
  ":U",
  "'O",
  "-O",
  "?O",
  "?U",
];
export async function punctuate(text) {
  model ??= await ort.InferenceSession.create("/models/punct.onnx", {
    executionProviders: ["wasm"],
  });
  const { input, positions } = wordPieces(text.split(" "));
  if (input.length > 256) return [];
  const feeds = {};
  for (const name of model.inputNames) {
    const values =
      name === "input_ids"
        ? input
        : input.map(() => (name === "attention_mask" ? 1 : 0));
    feeds[name] = new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [
      1,
      input.length,
    ]);
  }
  const outputs = await model.run(feeds);
  const logits = outputs[model.outputNames[0]];
  const tags = positions.map((i) => {
    const scores = logits.data.subarray(
      i * labels.length,
      (i + 1) * labels.length,
    );
    return labels[scores.indexOf(Math.max(...scores))];
  });
  for (const t of [...Object.values(feeds), ...Object.values(outputs)])
    t.dispose();
  return tags;
}

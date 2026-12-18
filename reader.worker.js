import * as ort from "onnxruntime-web/wasm";
import { decode, PIXELS, SIDE } from "./speech.js";
ort.env.wasm.wasmPaths = self.location.origin + "/wasm/";
ort.env.wasm.numThreads = self.crossOriginIsolated
  ? Math.min(3, navigator.hardwareConcurrency || 1)
  : 1;
let session, tokens;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      const base = "/models/speech/";
      tokens = await (await fetch(base + "tokens.json")).json();
      session = await ort.InferenceSession.create(
        base + "lipread_ctc.int8.onnx",
        { executionProviders: ["wasm"] },
      );
      self.postMessage({ ready: true });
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
    const { log_probs } = await session.run({ video });
    const text = decode(log_probs.data, tokens);
    video.dispose();
    log_probs.dispose();
    self.postMessage({ text, ms: Math.round(performance.now() - start) });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

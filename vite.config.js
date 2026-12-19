import { defineConfig } from "vite";
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
export default defineConfig({
  server: { headers },
  preview: { headers },
  optimizeDeps: {
    include: [
      "onnxruntime-web/wasm",
      "@mediapipe/tasks-vision",
      "@huggingface/transformers",
    ],
  },
  build: {
    rollupOptions: {
      input: {
        live: "index.html",
        lab: "lab.html",
        practice: "practice.html",
        calibrate: "calibrate.html",
        phrases: "phrases.html",
      },
    },
  },
  worker: { format: "es" },
});

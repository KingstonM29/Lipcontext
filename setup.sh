#!/usr/bin/env bash
set -eu
dir=public/models/Xenova/bert-base-uncased
mkdir -p "$dir/onnx" public/wasm
cp node_modules/@mediapipe/tasks-vision/wasm/* public/wasm/
cp node_modules/onnxruntime-web/dist/ort-wasm*.{mjs,wasm} public/wasm/
fetch() {
  if [ ! -f "$2" ]; then
    curl --retry 2 -fsSL "$1" -o "$2.part"
    mv "$2.part" "$2"
  fi
}
fetch https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task public/models/face.task
echo '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff  public/models/face.task' | shasum -a 256 -c -
for file in config.json tokenizer.json tokenizer_config.json onnx/model_quantized.onnx; do
  echo "Checking $file"
  fetch "https://huggingface.co/Xenova/bert-base-uncased/resolve/ab680a327acc2d9c3bd279ffb1cd43454181f743/$file" "$dir/$file"
done
echo "f2c1ce78f723dfa260bf743c56596ddd5097e45081cdffa24820aab900855ed0  $dir/onnx/model_quantized.onnx" | shasum -a 256 -c -

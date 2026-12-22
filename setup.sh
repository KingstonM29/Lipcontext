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
fetch https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task public/models/hand.task
echo 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1  public/models/hand.task' | shasum -a 256 -c -
for file in config.json tokenizer.json tokenizer_config.json onnx/model_quantized.onnx; do
  echo "Checking $file"
  fetch "https://huggingface.co/Xenova/bert-base-uncased/resolve/ab680a327acc2d9c3bd279ffb1cd43454181f743/$file" "$dir/$file"
done
echo "f2c1ce78f723dfa260bf743c56596ddd5097e45081cdffa24820aab900855ed0  $dir/onnx/model_quantized.onnx" | shasum -a 256 -c -

echo "Checking Auto-AVSR sentence model (non-commercial research only)"
speech=public/models/speech
mkdir -p "$speech"
base=https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx/resolve/9359b251b8d9b8e2d63bada99013bb92eee3b087
fetch "$base/tokens.json" "$speech/tokens.json"
echo "97f0f20cfebadaf51f7cdb9e7a26835fa0fbd6a956701434e899a4f9934d979c  $speech/tokens.json" | shasum -a 256 -c -
echo "First run downloads about 203 MB for sentence recognition."
fetch "$base/lipread_ctc.int8.onnx" "$speech/lipread_ctc.int8.onnx"
echo "da02d72ee472eb3d7d50f7dd309bfe81973acb4cac8bb770dd86aa97872f195b  $speech/lipread_ctc.int8.onnx" | shasum -a 256 -c -

echo "Checking English punctuation model (111 MB on first run)"
fetch https://huggingface.co/olegphenomenon/bert-restore-punctuation-onnx/resolve/29913fbe6fbdfa876c45be28190543bb9c223d3e/model_quantized.onnx public/models/punct.onnx
echo "b80dc24b0744af96eafd426a1f396388923b9c9a7bff5e261a429c35f34be6c9  public/models/punct.onnx" | shasum -a 256 -c -

echo "Checking sentence reader (non-commercial research only)"
echo "First run downloads about 480 MB and keeps 120 MB."
node tools/sentence-weights.js public/models/sentence
cp sentence/*.onnx public/models/sentence/

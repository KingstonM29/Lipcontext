# Sentence reader: design and handoff

Status: approach approved by Kingston on 2026-12-18. Nothing in the app has been built yet.

## Goal
Mouth a natural sentence and have the words worked out from how they fit together, well enough to type at the cursor in Notes or Messages. Add clearer mouth-shape lines. Then push to `main` so the MacBook can pull and test.

## Measured so far
Word error rate on 166 labelled clips of people speaking (every 4th clip of `work/samples.parquet`), not silent mouthing:

| Setup | WER |
|---|---|
| CTC greedy (lip reading alone) | 31.6% |
| Current app (greedy + BERT swaps) | 30.6% |
| 50-best rescored by distilgpt2 / SmolLM2-135M | 30.1% / 30.3% |
| Attention decoder + CTC, beam 5 | 27.9% |
| Same + subword language model, beam 5 | 27.4% |
| Same, beam 10 | 26.9% |
| Same, beam 40 (published settings) | 26.0% |

The published 19.1% was not reproduced on these clips. Times were about 115-260 ms a clip for beams 5-10 in native PyTorch on the M6 Mac mini, excluding the encoder. Browser speed is unmeasured. These are small-sample numbers: no settings were tuned, and a planned run over all 661 clips was stopped before it scored anything.

## Approaches
1. Restore the attention decoder and language model (chosen): best measured gain, larger download, slower final text.
2. Sentence scorer only: about half a point better than today.
3. Personal training on Kingston's mouthing: later, needs recordings.

## Design
- Keep the fast green draft. On a pause, replace it with the full reading, which may add, remove or change words.
- Type only the final version. Underline shaky words in the Lipcontext window.
- Everything stays local. Ship only if it beats 30.6% and the wait after a pause is reasonable.
- Mouth shapes: the bundled MediaPipe Face Landmarker can output blendshapes. Use them for clearer lines and a live label (closed, rounded, wide, open).
- Show camera frame rate: the model card reports 38% / 48% / 60% WER at 25 / 15 / 10 fps.

## Build notes
- Weights: `Amanvir/LRS3_V_WER19.1` @ c0b413f (1.0 GB, only `decoder.*` needed) and `Amanvir/lm_en_subword` @ f4e39b6 (215 MB). Research and non-commercial use only. Keep weights out of Git.
- The shipped encoder must also output `/encoder/after_norm/LayerNormalization_output_0` for the decoder to read.
- Open: how the MacBook gets a converted, quantized decoder (convert during setup, or host it).
- Reference decoder and search: `work/sentence-eval/joint.py` in the Codex project folder on the Mac mini. Its paths point at a temporary folder and need changing.

## Next steps
1. Extend `joint.py` to all 661 clips. Tune beam size and weights on one half and score on the other. Also try averaging each clip with its mirror image.
2. Export and quantize the decoder, then time it in the Mac app's WebKit view.
3. Connect it to final phrases, add mouth shapes, test, push to `main`.

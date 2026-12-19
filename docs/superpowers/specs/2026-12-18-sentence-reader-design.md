# Sentence reader: design

Status: approach approved and built on 2026-12-18. Not yet tested on silent mouthing with a real camera.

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

## Result
- 400 held-out clips: 29.7% of words wrong before, 25.7% after (see `docs/scores.md`).
- Chromium on the M6 Mac mini: final text 0.4 to 1.7 s after a 1 to 5 s phrase, 0.1 to 0.5 s more than the quick reading.
- The Mac app was limited to one thread. Cross-origin isolation headers cut a three second blank clip from 2.5 s to 1.2 s.
- The doubt underline marks 22% of words and catches 56% of wrong ones on the tuning clips.
- Mouth shapes come from the practice-and-scoring work, which names them from tracked lip distances rather than blendshapes.

## Next
1. Score Practice recordings of silent mouthing from the MacBook.
2. Let Kingston tap a doubted word to pick another.
3. Tune to Kingston's recordings, kept only if the score improves.

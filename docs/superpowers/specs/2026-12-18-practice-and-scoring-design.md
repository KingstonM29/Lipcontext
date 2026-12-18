# Practice, scoring and mouth shapes: design

Approved in conversation on 2026-12-18. Items marked **(call)** were not discussed and are the builder's decision.

## Intent

Make Lipcontext read silently mouthed English more accurately, starting with one person: Kingston. Assumed use is silent dictation around other people. "For Kingston first" is the proposed default they accepted; they did not separately answer whether it should later work for anyone.

## Evidence

- Silent speech reads worse than voiced speech: up to 8.5 points lower classification rate when trained on normal speech (arXiv 1802.06399, digits and short phrases).
- A 2023 paper calls AV Digits the only public set with both normal and silent speech (arXiv 2305.14203). It covers digits and 10 short phrases.
- Adapting to one speaker: baseline 47.3% word error rate (WER), 46.2% with 1 minute, 42.5% with 15 minutes. Five minutes helped 19 of 20 speakers (arXiv 2409.00986). This was voiced video, so the gain on silent mouthing is unknown.
- The shipped int8 model with greedy decoding: 28.5% WER on the first 100 LRS3 test clips. The original reports 19.1% on the full test with beam search and a language model. The shipped file has only the encoder and CTC head.
- Frame rate matters: 38%, 48% and 60% WER at 25, 15 and 10 fps on 30 clips (model card).

## Goals

1. Every recognition change has a before and after score.
2. Kingston can record a reusable silent set in about 10 minutes.
3. Whole-sentence choice replaces single-word swaps, if it scores better.
4. The live view shows mouth shapes, camera rate and uncertain words.
5. A model tuned to Kingston, kept only if it beats the untuned one on held-out recordings.

## Non-goals

- Collecting or training on a large public dataset.
- Multi-person setup, accounts, sync or upload.
- Commercial release. The current weights are research and non-commercial only.
- Separating pat, bat and mat by sight. Context decides those.

## Anti-goals

- Mouth video leaving the Mac or entering Git.
- A score that looks better because test clips were used for tuning.
- Text the person did not mouth, invented by a language model.

## Approaches

| Approach | Trade-off |
|---|---|
| Fetch more public data and retrain | Mostly voiced, restrictive licences, large compute. Does not address silent mouthing. |
| Improve decoding only | Cheap and measurable, but does not learn the person's mouth. |
| **Score, record, decode better, then tune (picked)** | Needs about 10 minutes of recording. Each stage is useful if the next one fails. |

## Stages

### 1. Scoring

- A command scores a set of clips and prints WER, the number of clips, and the worst sentences.
- It runs the same decoding code as the app, in Node with the installed `onnxruntime-node` **(call)**.
- Voiced benchmark: the 661 LRS3 test clips in the Codex work folder (`samples.parquet`). They stay outside the repo. Choose settings on one fixed part and report on the rest **(call)**.
- The benchmark uses ready-made crops, so it does not test the app's own cropping. Kingston's recordings do.

### 2. Practice

- A Practice page shows one phrase at a time. The person mouths it, then keeps, redoes or skips it.
- Phrases cover all common English mouth shapes and lookalike pairs in sentences. They are written for this project, not copied from a dataset **(call)**.
- Each clip stores the 88x88 grayscale mouth frames with their times, the phrase, date, camera rate and group. No full-face video and no sound.
- One phrase in five is permanently marked "test" before recording. Test clips are never used for tuning or choosing settings **(call)**.
- The Mac app saves to `~/Library/Application Support/Lipcontext/practice/` through its existing native message channel. Browser storage will not work: the app's local address changes on each launch. The read-only local server stays read-only.
- Saving starts only after the person opens Practice and presses record. "Delete all" removes every clip. The README and footer text change to say this.
- In the browser fallback, Practice is unavailable and says so **(call)**.

### 3. Whole-sentence choice

- Keep the visual beam search and score complete candidate sentences with a local language model, combined with the visual score.
- Candidates come only from the visual model.
- Compare options on the tuning part, then report once on the held-out part. Ship only if WER falls and added delay on finished lines stays under one second on this Mac **(call)**.
- Keep the Context switch, so original readings remain available.

### 4. Live view

```text
[ camera + lip outline ]   Camera 30 fps
 lips closed -> open wide -> tongue to teeth
 I gave my dog a [pat v]   bat · mat
```

- The strip names the visible mouth shape from lip landmarks. It is feedback only and does not change recognition. It names only what a camera can see: lips closed, open wide, rounded, spread, lip to teeth. Tongue position appears only if it proves detectable **(call)**.
- Camera rate shows a warning below 25 fps.
- Uncertain words offer the visual model's alternatives. A tap fixes the caption.
- With "Save my fixes" on (off by default), a fix is stored as a tuning example **(call)**.
- Text already typed into another app is not changed by a later fix **(call)**.
- Visual style follows the current dark and green look.

### 5. Tuning

- Runs outside the app with Python, starting from the original checkpoint, on the tuning recordings only.
- Export to the same input and output format, so the app loads it as a replacement file kept outside Git.
- Keep it only if it beats the untuned model on test recordings. With few test clips the result is noisy, so report a confidence interval.
- This is a feasibility trial. Stop and report if training does not fit in 16 GB of memory.

## Constraints

- macOS 14 or newer, Node 22.12 or newer, no new servers, local inference.
- Codex or another session may be using the main folder. Work happens on branch `practice-and-scoring` in a separate worktree. Nothing is pushed or merged without Kingston's go-ahead.

## To check while building

The Mac app's server does not send the cross-origin isolation headers that the Vite config sends. The reader then falls back to one thread, which may slow captions. Measure before changing it.

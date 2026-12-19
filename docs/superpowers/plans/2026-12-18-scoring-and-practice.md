# Scoring and Practice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure lip reading accuracy on saved clips, and let Kingston record a private set of silently mouthed phrases.

**Architecture:** One clip format is shared by the benchmark and Practice. A Node command runs the app's own decoding modules over a folder of clips. A new Practice page records clips and hands them to the Mac app, which writes them to Application Support.

**Tech Stack:** Vanilla JS, Vite, `node --test`, onnxruntime-node (already installed), Swift/WebKit. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-18-practice-and-scoring-design.md`, stages 1 and 2. Stages 3 to 5 get their own plans once there are scores.

## Global Constraints

- macOS 14 or newer, Node 22.12 or newer, local inference, no new servers.
- Mouth video never leaves the Mac or enters Git. The local asset server stays read-only.
- Test clips are never used for tuning or choosing settings.
- Clip format: `<id>.json` `{id, text, group: "tune"|"test", times: number[], recorded, fps}` beside `<id>.bin`, which holds `times.length * 7744` bytes of 88x88 grayscale.
- Work on branch `practice-and-scoring`. Do not push or merge.

## Review Focus

1. Face leaves the frame during a take: refuse the take and say why (Task 3).
2. Camera runs below 20 fps: refuse the take and suggest more light (Task 3).
3. App is closed halfway: reopening resumes at the first unrecorded phrase (Task 3).
4. Saving fails, for example on a full disk: show the error and stay on the same phrase (Tasks 4 and 5).
5. A clip on disk is truncated or has an unsafe name: scoring names the bad file, and the app never writes outside its folder (Tasks 2 and 4).

---

### Task 1: Word error rate

**Files:** Create `score.js`, `score.test.js`

**Interfaces:** Produces `normalize(text): string`, `errors(reference, guess): {errors, words}`, `summarize(results: {errors, words}[]): {wer, low, high, clips}` (WER in percent, 95% bootstrap interval over clips, fixed seed).

- [ ] Tests: case and punctuation ignored, apostrophes kept; `errors("a bat flew past me", "a pat flew me")` is `{errors: 2, words: 5}`; empty guess counts every word; inserted words count; `summarize` weights by words and is repeatable.
- [ ] Run `npm test`: new tests fail. Implement. Run again: all pass. Commit.

### Task 2: Score command and voiced benchmark

**Files:** Create `clips.js`, `clips.test.js`, `tools/score.js`, `tools/lrs3_clips.py`; modify `language.js`, `package.json`

**Interfaces:** Produces `readClips(dir): {id, text, group, frames: {time, pixels}[]}[]`. `npm run score -- <dir> [--part tune|test] [--limit n]`.

- `tools/lrs3_clips.py <parquet> <out> --packages <dir>` centre-crops 96x96 to 88x88, times 40 ms apart. The first 261 clips are `tune`, the other 400 `test`.
- The command reports two lines, "Original" and "With context", using `resample`, `decode`, `beamSearch`, `alternatives` and `correct` from the app.
- `language.js` touches `location` only in a browser and reads `public/models` in Node.

- [ ] Tests: `readClips` round-trips a clip; a truncated `.bin` throws an error naming the file; an empty folder throws "No clips".
- [ ] Implement, run `npm test`, convert the 661 clips into the Codex work folder, score them, record the result in `docs/scores.md`. Commit.

### Task 3: Phrases and take checks

**Files:** Create `phrases.js`, `practice-take.js`, `practice-take.test.js`

**Interfaces:** Produces `phrases: {id, text, group}[]`, `lookalikes: string[][]`, `nextPhrase(clips: {id}[]): phrase` (fewest takes, then list order; clip ids are `<phraseId>-<timestamp>`), `trim(frames)`, `problem(frames): string | null`.

- 100 original phrases, every fifth is `test`.
- `trim` keeps 360 ms before the first movement and 620 ms after the last, with the live segmenter's thresholds.
- `problem` order: no movement, gap over 320 ms ("lost your mouth"), under 20 fps, over 12 s.

- [ ] Tests: 100 unique phrases, 20 `test`, each lookalike word is present in `tune`; resume picks the first unrecorded phrase, then starts round two; each `problem` case; `trim` limits.
- [ ] Check mouth-shape coverage once against CMUdict, outside the repo. Implement, pass, commit.

### Task 4: Saving in the Mac app

**Files:** Create `mac/Practice.swift`; modify `mac/main.swift`

**Interfaces:** Produces message handler `practice`, reachable only from `/practice.html`, with replies. Requests: `{kind:"list"}` gives `[{id}]`; `{kind:"save", clip, pixels: base64}` gives `true`; `{kind:"deleteAll"}` gives `true`. Failures reject with a readable message.

- `PracticeStore(root: URL)` with `save`, `list`, `deleteAll`. Ids match `^p[0-9]{3}-[0-9]{13}$`. Byte count must equal `times.count * 7744`, with 10 to 500 frames. Write `.bin` first, then `.json`, both atomic, folder readable only by the user.
- `--check` runs the store in a temporary folder: save, list, reject a bad id, reject a short file, delete all.

- [ ] Add the check, implement, run `./Start.command --check`: passes. Commit.

### Task 5: Practice page

**Files:** Create `practice.html`, `practice.js`, `practice.css`, `tracker.js`; modify `index.html`, `live.js`, `vite.config.js`, `README.md`

**Interfaces:** Consumes Tasks 3 and 4. `tracker.js` exports `createTracker()`, moved from `live.js`.

- Flow: phrase shown, Record (or Space), mouth it, Stop (or Space), then Keep (Return), Redo or Skip. Progress reads "12 of 100". Nothing is saved before Keep.
- Delete all asks for a second click on the same button. No browser dialog.
- Without the Mac app the page says "Open the Mac app to practice."
- Footer: "Mouth clips are saved only on this Mac." README privacy text updated.

- [ ] Run `npm test`, `npm run build`, `./Start.command --check`. Drive the page in a browser with simulated video and a fake bridge: record, keep, save failure, low frame rate, delete all. Look at screenshots. Commit.

# Lipcontext

Live, video-only English captions in a local browser window. Mouth a sentence in front of your webcam. You don't need to train words, select a vocabulary, or type a prompt.

**Experimental, non-commercial research prototype.** The green lines show detected lip positions. Tracking can work even when recognition is wrong. Check the transcript before relying on it. The model was trained on videos of people speaking, and silently mouthing words can look different.

## Start on a Mac

Install Node.js 22.12+ or 24 with npm, Git and a recent Chrome browser. In Terminal run

```sh
git clone https://github.com/KingstonM29/Lipcontext.git
cd Lipcontext
./Start.command
```

The launcher installs dependencies if needed, downloads about 440 MB of models on the first run, builds locally and opens a Chrome app window. If Chrome isn't in /Applications, the default browser opens instead. Keep Terminal running. To quit, close the app and press Control-C in Terminal. Double-click Start.command to reopen.

1. Allow camera access in Chrome and macOS when prompted. No microphone is requested.
2. Face the camera in good lighting. Wait for **Ready** and check that both green contours follow your lips.
3. Mouth a short phrase naturally. Try “I would love to hear from you.” Pause with your mouth still for about a second between phrases.
4. Green text is a draft. White lines are completed guesses. **Copy** includes any visible draft. **Clear** also discards pending results. **Stop camera** releases the camera and finishes the current phrase. Hiding the page stops capture too.

If you denied access, enable camera access for the site and browser, then press **Start camera**. To run the original single-word experiment, open **Word lab**. Its text demo compares bat, pat and mat using the surrounding sentence.

## Context and notes

**Context correction** is on by default. The first reading appears immediately. A local English model checks ambiguous words against the surrounding phrase and up to 16 words from the previous two lines. For example, a close call between “bat” and “pat” can resolve differently in “In the dark cave, a bat flew past me” and “I gave my dog a pat on the head.” Hover over a dotted underline to see the original word. Switch context off to compare with the original words and basic punctuation.

For a shopping note, mouth “add these to what I need” and pause. Then mouth “lettuce tomatoes onion” without saying any punctuation. If those words are recognized, the note will read

```text
What I need
• Lettuce
• Tomatoes
• Onion
```

- **Bullets** starts a list manually. **End list** or mouthing “end list” returns to sentences. **Clear** also exits list mode.
- Some short grocery sequences turn into bullets automatically. Common combinations such as “olive oil” and “two bags of rice” stay together. “To do list” can introduce tasks like “call Mom and pay rent.”
- List detection uses English cues, a small grocery vocabulary and grouping rules. Unfamiliar multiword items can split incorrectly. An explicit list bypasses sentence correction to preserve item names.
- For prose, the app estimates capitalization, sentence breaks, commas and questions. **Copy** includes the visible punctuation and line breaks. Wait for the context check to finish before copying a completed note.

## How live captions work

- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) locates the eyes and lips. The overlay is drawn separately from the camera image. The input is an aligned, grayscale 88×88 mouth crop resampled to 25 frames per second.
- Relative changes in mouth opening and width start a segment. After a short pre-roll, the app requests drafts about every 1.3 seconds while motion continues. Pauses close a phrase. Long stretches split after at most about seven seconds, which can cut words in half.
- A browser worker runs [Auto-AVSR](https://github.com/mpc001/auto_avsr) through ONNX Runtime Web and decodes subword predictions with greedy CTC. Pending drafts are replaced with newer ones if decoding lags. Timing depends on your device. Facial motion can trigger false captions, and words with similar lip shapes are ambiguous.
- With context enabled, a CTC prefix beam search keeps up to 20 visual hypotheses. It considers single-word substitutions in otherwise matching phrases, within 2.5 log-score units of the original. A separate worker checks up to three positions with [BERT](https://huggingface.co/Xenova/bert-base-uncased) and applies a capped language bonus. Only words represented by a single BERT token are eligible. BERT cannot add a missing word or select a word absent from the visual candidates. Plausible guesses can still be wrong.
- An [English punctuation model](https://huggingface.co/felflare/bert-restore-punctuation) supplies casing and punctuation using the same tokenizer. If this step fails, simple punctuation rules still work. The displayed decode time covers visual processing only.
- The separate Word lab uses dynamic time warping on your examples and BERT to break close ties in a typed sentence.

## Privacy and model terms

Setup fetches assets from Google, Hugging Face and npm. The app runs inference locally, without uploading camera frames or transcripts. Video crops and examples stay in memory. Copying text puts it on your system clipboard.

The [quantized Auto-AVSR checkpoint and vocabulary](https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx) by eschmechel are derived from the LRS3 visual model by Ma et al. The model publisher specifies **research and non-commercial use only**. See the linked model card before use. The punctuation weights use the [quantized ONNX conversion](https://huggingface.co/olegphenomenon/bert-restore-punctuation-onnx). Model weights are downloaded separately and excluded from Git.

## Development

```sh
npm ci --ignore-scripts
npm run models
npm test
npm start
```

Open the local URL printed by Vite. Run `npm run build` to build both pages. On Mac, `./Start.command --check` verifies the local server without opening a camera window. Serve the build at the site root on localhost or HTTPS. The Vite config enables cross-origin isolation for multi-threaded inference.

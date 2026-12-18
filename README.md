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

The launcher installs dependencies if needed, downloads about 330 MB of models on the first run, builds locally and opens a Chrome app window. If Chrome isn't in /Applications, the default browser opens instead. Keep Terminal running. To quit, close the app and press Control-C in Terminal. Double-click Start.command to reopen.

1. Allow camera access in Chrome and macOS when prompted. No microphone is requested.
2. Face the camera in good lighting. Wait for **Ready** and check that both green contours follow your lips.
3. Mouth a short phrase naturally. Try “I would love to hear from you.” Pause with your mouth still for about a second between phrases.
4. Green text is a draft. White lines are completed guesses. **Copy** includes any visible draft. **Clear** also discards pending results. **Stop camera** releases the camera and finishes the current phrase. Hiding the page stops capture too.

If you denied access, enable camera access for the site and browser, then press **Start camera**. To run the original single-word experiment, open **Word lab**. Its text demo compares bat, pat and mat using the surrounding sentence.

## How live captions work

- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) locates the eyes and lips. The overlay is drawn separately from the camera image. The input is an aligned, grayscale 88×88 mouth crop resampled to 25 frames per second.
- Relative changes in mouth opening and width start a segment. After a short pre-roll, the app requests drafts about every 1.3 seconds while motion continues. Pauses close a phrase. Long stretches split after at most about seven seconds, which can cut words in half.
- A browser worker runs [Auto-AVSR](https://github.com/mpc001/auto_avsr) through ONNX Runtime Web and decodes subword predictions with greedy CTC. Pending drafts are replaced with newer ones if decoding lags. Timing depends on your device. Facial motion can trigger false captions, and words with similar lip shapes are ambiguous.
- The separate Word lab uses dynamic time warping on your examples and BERT to break close ties in a typed sentence. BERT does not rewrite live captions.

## Privacy and model terms

Setup fetches assets from Google, Hugging Face and npm. The app runs inference locally, without uploading camera frames or transcripts. Video crops and examples stay in memory. Copying text puts it on your system clipboard.

The [quantized Auto-AVSR checkpoint and vocabulary](https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx) by eschmechel are derived from the LRS3 visual model by Ma et al. The model publisher specifies **research and non-commercial use only**. See the linked model card before use. [BERT](https://huggingface.co/Xenova/bert-base-uncased) is used for the optional Word lab. Model weights are downloaded separately and excluded from Git.

## Development

```sh
npm ci --ignore-scripts
npm run models
npm test
npm start
```

Open the local URL printed by Vite. Run `npm run build` to build both pages. On Mac, `./Start.command --check` verifies the local server without opening a camera window. Serve the build at the site root on localhost or HTTPS. The Vite config enables cross-origin isolation for multi-threaded inference.

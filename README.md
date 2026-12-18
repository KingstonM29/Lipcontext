# Lipcontext

A browser experiment in silent word recognition. Teach it a few words with your webcam, then type a sentence with a blank and mouth the missing word. It compares motion and uses English sentence context to rank the candidates.

**Scope:** One isolated word per recording, chosen from your examples. It cannot transcribe continuous speech or identify words outside that set. It does not look at your surroundings or screen.

## Run locally on macOS

Use Node.js 22.12+ or 24, npm, Git and a recent Chrome browser.

```sh
git clone https://github.com/KingstonM29/Lipcontext.git
cd Lipcontext
npm ci --ignore-scripts
npm run models
npm start
```

On a Mac with Node installed, you can also run `./Start.command` from the project directory to set up and open the app.

Open the local URL printed by Vite. Setup downloads model files from Google and Hugging Face (about 125 MB). Keep the terminal running while using the app. Press Control-C to stop the server.

## Try it

1. **Without a camera**, click **Try a text demo**. Change the sentence and try again. The demo holds visual evidence equal for three words to isolate the language model.
   - In the dark cave, a _ flew past me.
   - I gave my dog a _ on the head.
   - Please wipe your feet on the _.
2. **With a camera**, click **Start camera** and allow video. Face the camera in good light. Type `bat`, click **Record example**, and mouth it once during “Mouth now”. Repeat two or three times. Change the label to `pat`, then `mat`, recording each the same way.
3. Enter a sentence with one underscore. Click **Read my lips** and mouth the missing word. Compare the closest motion match with the final suggestion. Click any alternative to correct the displayed sentence.

## How it works

[MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) tracks the face. The app normalizes seven distances around the lips and jaw by eye separation. Dynamic time warping compares two-second sequences with recorded examples. [BERT via Transformers.js](https://huggingface.co/Xenova/bert-base-uncased) scores the missing word. The language penalty is capped at 0.015 motion-distance units, an experimental heuristic. See engine.js.

Use common English words consisting of a single BERT token. Unsupported words or language model errors trigger motion-only results for camera trials. Similar lip shapes can be indistinguishable. The model may favor a plausible but incorrect word and always picks from the list after a valid capture. No accuracy benchmark yet.

## Privacy and development

No microphone request. Processing runs in your browser with locally served models. The app keeps examples in page memory and does not upload or save recordings. **Stop camera** ends the video stream. **Clear examples** deletes training examples. Reloading also resets training.

Run `npm test` for scoring tests and `npm run build` after model setup for a static build. Serve dist at the site root on localhost or HTTPS. Model weights are excluded from Git and remain subject to their respective terms.

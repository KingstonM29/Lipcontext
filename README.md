# Lipcontext

Live, video-only English captions in a local browser window. Mouth a sentence in front of your webcam. You don't need to train words, select a vocabulary, or type a prompt.

**Experimental, non-commercial research prototype.** The lines on your face show detected positions. Tracking can work even when recognition is wrong. Check the transcript before relying on it. The model was trained on videos of people speaking, and silently mouthing words can look different.

## Start on a Mac

Use macOS 14 or newer, Apple Command Line Tools (Git and Swift), and Node.js 22.12+ or 24 with npm. Run these commands once on a new Mac.

```sh
mkdir -p ~/Developer
cd ~/Developer
git clone https://github.com/KingstonM29/Lipcontext.git
cd Lipcontext
npm ci --ignore-scripts
npm test
./Start.command --check
./Start.command
```

Setup downloads about 900 MB of model files on the first run and keeps about 560 MB. The check builds the local app and tests its face tracker, decoder and context worker on synthetic inputs. It passes a finished caption through Type at cursor into a temporary, in-memory text view and checks spacing, lists, duplicate results, cursor movement and cancellation. This needs no Camera or Accessibility permission. Use the blank note test below to verify actual insertion in another app.

The last command installs the app in **Applications**. Open it from there next time. Run `./Start.command` again only after updating. The app bundle includes the models locally. Keep it out of Git.

1. Allow **Camera** for Lipcontext. Face the camera in good lighting and wait for **Ready**. Expand **Face calibration**, capture your rest pose, then select **Calibrate movements** and follow the prompts. For millimeter estimates, first use **Calibrate with a card** with a blank 85.6 mm wide card or enter your measured pupil distance. For camera distance, enter a measured starting distance and check it against a second distance. See the [measurement guide](docs/calibration.md) for the lines, math and limitations.
2. Mouth a short phrase naturally. Try “I would love to hear from you.” Pause with your mouth still for about a second between phrases.
3. Grey text is a draft. White lines are completed guesses. **Copy** includes any visible draft. **Clear** also discards pending results. **Stop camera** releases the camera and stops system typing. Closing the window does not. Lipcontext keeps running with its icon at the top right of the screen.
4. To help tune Lipcontext to you, open **Practice** in the Mac app. It shows 100 short phrases. Press Space, mouth the phrase, press Space again, then Return to keep it. You can stop anytime and pick up where you left off.
5. Open **Your phrases** and add sentences you say often, one per line. When you mouth one, the app checks this list before guessing freely. It uses a saved sentence only when your lips fit it nearly as well as the best free reading and clearly better than the others. The list stays on this Mac.
6. For the original single-word experiment, open **Word lab**. Its text demo compares bat, pat and mat using the surrounding sentence.

### Fix a caption without the keyboard

**Head and hand controls** is on by default. Use it within 8 seconds of a finished caption.

- **Wrong:** shake your head side to side twice, or hold a thumb down. A gentle shake is enough. Lip reading pauses and up to three other sentences appear over the camera picture. They are see-through, and the picture widens to show your hand. Words that differ from the caption are bold and underlined.
- **Right:** just carry on. You can also nod twice or hold a thumb up. With the menu open, that keeps the caption.
- **Choose:** point with your index finger. Pink lines follow your hand and a ring sits on your fingertip. When a row gets a thick white frame, pinch your thumb and finger together. The mouse, the keys 1 to 3 and Escape also work.
- **Type how it starts:** with the menu open, just start typing. One letter or a few words is enough. The app reads your lips again, keeping only sentences that start that way. Press 1 to 3 to choose, or Return for the first. **Use “…”** takes exactly what you typed. Head and hand signs are ignored while there is text in the box. If you type in another app with **Type at cursor**, click the Lipcontext window first. The text in the other app then has to be fixed by hand.
- **None of them:** shake your head again or choose **Say it again**. The caption is removed, and those sentences are avoided the next time. **Fix one word** asks which word is wrong. **Remove** deletes the caption.

**Calibrate your hand.** With the camera on, select **Calibrate hand** below the camera picture. Hold up an open hand, move your pointing finger as far as is comfortable, then pinch three times. The pink lines show what is being tracked. This sets which part of the picture the menu covers and how close your fingers must get to count as a pinch. It is saved on this device. **Reset** goes back to the usual values.

The menu closes after 12 seconds without use, or 30 once you have typed something. If **Type at cursor** already typed the caption, the text in the other app is replaced too, but only if the cursor is still right after it and nothing there has changed.

Hands are tracked on this Mac, only while a caption can still be fixed. The head and hand rules were tested on simulated movements, not on real people, so expect missed or false signs. The right sentence is often not among the three. See [how often it is](docs/scores.md#sentences-offered-after-a-wrong-caption).

### Use Claude for better captions and commands

This is optional and off by default. It needs the Mac app, an internet connection and an Anthropic API key, which is billed separately from a Claude subscription.

1. Create a key at [platform.claude.com](https://platform.claude.com). Below the transcript, select **Add API key** and paste it into the window that opens. The key is kept in this Mac's Keychain. The app's web page never sees it.
2. Switch on **Claude**. The line beside it shows how many requests were made since the page opened, and roughly what they cost.

**Captions.** The first reading appears as usual. Claude then compares the sentences the readers considered, with up to four earlier captions for the topic. If it is sure of a better one, the caption changes, and so does text typed at the cursor. Otherwise its suggestions come first when you shake your head. A caption you have edited is left alone.

**Commands.** Select **Command**, or hold up an open palm for a second. Mouth what you want and pause. Claude can open the browser, search the web, or find a song from its title or a few words of its lyrics. Up to three guesses appear over the camera picture. Point and pinch, press a number, or nod for the first one. Shake your head to say it again. Nothing opens until you choose. Searches open on Google and songs on YouTube.

Claude sees words only, so it cannot hear a tune. Mouthing lyrics is harder to read than speaking them. How much Claude improves silent captions has not been measured yet. macOS may ask for permission to use the saved key after each rebuild. Choose **Always Allow**.

### Try two pretrained sentence readers on Apple silicon

For fewer manual corrections, quit Lipcontext completely and run `./Start.command --flare` from the repo once. This needs Python 3.11–3.14 with pip and venv, in addition to the standard Mac setup. Set `PYTHON=python3.13` before the command if needed. Allow about 6 GB of extra disk space. The optional setup downloads the 4.85 GB [FLARE Large Transformer checkpoint](https://huggingface.co/Anony94/FLARE-checkpoints), verifies its SHA-256 and sets up an isolated PyTorch runtime. It tests the weights before opening the app.

Keep **Context correction** and **FLARE Large** on. Wait for **Two models · Final captions**, mouth a sentence naturally and pause. Auto-AVSR produces the quick draft. On a pause the app weighs complete sentences from both readers and checks context. Look for **FLARE + Auto** beside the finished caption time. Saved phrase matches still take priority. Learning from corrections is optional. You can switch FLARE off to free memory or compare the original reader. The Mac remembers this switch. Use the installed app on later launches.

The second reader runs on the CPU. It receives the same 88 × 88 mouth crops over a private local pipe and requires no sound or full-face recordings. The original reader stays available during loading or if the second model fails. The browser version uses Auto-AVSR only. The optional runtime and model live under `~/Library/Application Support/Lipcontext/flare`, separate from Practice and your learning profile. See [model comparison and limitations](docs/scores.md#two-pretrained-readers).

### Teach Lipcontext your words

1. Complete **Face calibration** and **Calibrate movements** once. The Mac app remembers both. Repeat after changing cameras or zoom. Use **Reset** to remove the saved calibration.
2. Leave **Context correction** on and enable **Learn from corrections** before mouthing a phrase. Learning starts off. Stop **Type at cursor** while editing captions.
3. Click a word in a new finished caption. Choose **Confirm word** if correct, or choose or type a single replacement. Try the same word in another sentence. Editing the same occurrence updates its label. Deleting it or replacing it with multiple words removes its example while learning is active.
4. Check the local example count. One close match can add a suggestion to the word menu. Two consistent examples can change an uncertain word if the visual model considered that alternative. Two especially close repeats of the same correction can also supply a missing spelling. A change made by the language model takes priority. Check the dotted underlines before using the text.

Only explicit feedback on recent finished sentences teaches the app. Drafts, lists, matched saved phrases and unattended predictions never teach it. It keeps up to 8 examples per word and 256 total. Turn learning off to pause it. Click **Forget words** twice to erase the examples. **Clear** clears the transcript. The pretrained model stays unchanged.

### Type in another Mac app

Typing starts off. Click **Type at cursor** and enable **Lipcontext** in **System Settings → Privacy & Security → Accessibility**. This is a broad macOS permission. Only enable it for a build you trust. Typing starts once the permission is on. If macOS asks you to reopen the app, do so, then click **Type at cursor** again.

While the camera is on, the window shrinks to a small floating panel when you switch apps. Click Lipcontext in the Dock to enlarge it. To hide the window completely, close it. The menu bar icon at the top right shows solid lips while the camera is on and outlined lips while it is off. Click it to open the window, start or stop the camera or typing, or quit.

Click an empty text area in a new Notes note and mouth one sentence. Leave the insertion point there through the pause and context check. The app inserts finished text, including bullet line breaks, using the macOS Accessibility selected-text API. It never presses Return, sends messages, or uses the clipboard for dictation. Test in a blank note before using a Messages draft. Review predictions before sending.

Click **Stop typing** to return to captions only. Typing skips standard secure controls, nonempty selections and changed fields or insertion positions. Some apps and custom editors do not expose writable selected text. Use Copy for those. Rebuilding the locally signed app can require reauthorizing Accessibility. The Chrome fallback, `./Start.command --browser`, only supports captions.

### Keep two computers in sync

Use one clone on each computer. Before editing, check `git status` and run `git pull --ff-only` on a clean main branch. Test, commit and push intentional source changes. On the other computer, pull them and run `./Start.command` to rebuild. Close the old app first. Model downloads, app bundles, recordings and macOS permissions do not sync through Git.

## Context and notes

**Context correction** is on by default. The first reading appears immediately. A local English model checks ambiguous words against the surrounding phrase and up to 16 words from the previous two lines. For example, a close call between “bat” and “pat” can resolve differently in “In the dark cave, a bat flew past me” and “I gave my dog a pat on the head.” A finished phrase is read again as a whole sentence, so words can be added, removed or changed when you pause. A dotted underline marks a word the reader was not sure about or that context changed. Hover over it to see which. Click any finished word to pick another word the reader considered, type your own or remove it. This changes the transcript and what **Copy** copies, but not text already typed into another app. A wrong sentence can still read smoothly, so check underlined words before sending. Switch context off to see the quick reading with basic punctuation.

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
- [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) finds the fingertip and thumb for the correction menu. `head.js` and `hand.js` hold the rules for nods, shakes, thumbs and pinches.
- Relative changes in mouth opening and width start a segment. After a short pre-roll, the app requests drafts about every 1.3 seconds while motion continues. Pauses close a phrase. Long stretches split after at most about seven seconds, which can cut words in half.
- A browser worker runs [Auto-AVSR](https://github.com/mpc001/auto_avsr) through ONNX Runtime Web and decodes subword predictions with greedy CTC for the grey draft. Pending drafts are replaced with newer ones if decoding lags. Timing depends on your device. Facial motion can trigger false captions, and words with similar lip shapes are ambiguous.
- When a phrase ends, the model's own sentence decoder reads it again one word piece at a time. Each step weighs the lips and the words so far, a subword language model, and the CTC spelling, and keeps the ten best sentences. The graphs in `sentence/` hold no weights. Setup reads those from the [original checkpoint](https://huggingface.co/Amanvir/LRS3_V_WER19.1) and its [language model](https://huggingface.co/Amanvir/lm_en_subword) and stores them in 8 bits. If they cannot load, finished phrases use the quick reading.
- With context enabled, competing sentences (or up to 20 CTC paths for a draft) are compared. The app considers single-word substitutions in otherwise matching phrases, within 2.5 log-score units of the original. A separate worker checks up to three positions with [BERT](https://huggingface.co/Xenova/bert-base-uncased) and applies a capped language bonus. Only words represented by a single BERT token are eligible. BERT cannot add a missing word or select a word absent from the visual candidates. Plausible guesses can still be wrong.
- An [English punctuation model](https://huggingface.co/felflare/bert-restore-punctuation) supplies casing and punctuation using the same tokenizer. If this step fails, simple punctuation rules still work. The displayed decode time covers visual processing only.
- The separate Word lab uses dynamic time warping on your examples and BERT to break close ties in a typed sentence.

## Privacy and model terms

Setup fetches assets from Google, Hugging Face and npm. The app runs inference locally, without uploading camera frames or transcripts, unless you switch on **Claude**. Then each finished phrase is sent to Anthropic as text: the possible sentences with their scores and up to four earlier captions. Commands may use a web search. Video, mouth pictures and calibration are never sent. The model it uses needs 30 days of data retention. Live video crops and Word lab examples stay in memory. Calibration measurements and optional learned examples stay in Mac app settings or, in browser mode, site storage. Learned examples contain the confirmed word, any original misreading, a compressed numerical representation of the visual model output and optional movement measurements. Treat these as personal data. They do not sync via Git.

In Practice, each clip you keep is saved on this Mac in `~/Library/Application Support/Lipcontext/practice`. A clip holds small grayscale pictures of your mouth, the phrase and the frame times, with no sound or full-face video. **Delete all** on the Practice page removes them. Your phrases are saved in this Mac's app settings. Copying text puts it on your system clipboard.

The optional [FLARE code](https://github.com/jxzhanggg/FLARE) has an [MIT notice](docs/FLARE-LICENSE.txt). The authors list the [model weights](https://huggingface.co/Anony94/FLARE-checkpoints) under CC BY-NC 4.0. The app downloads weights separately.

The [quantized Auto-AVSR checkpoint and vocabulary](https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx) by eschmechel are derived from the LRS3 visual model by Ma et al. The model publisher specifies **research and non-commercial use only**. See the linked model card before use. The punctuation weights use the [quantized ONNX conversion](https://huggingface.co/olegphenomenon/bert-restore-punctuation-onnx). The sentence decoder and language model weights come from the same research checkpoint, so treat them as non-commercial too. Model weights are downloaded separately and excluded from Git.

## Development

```sh
npm ci --ignore-scripts
npm run models
npm test
npm start
```

Run `npm run score -- --personal` to compare word errors with and without personal examples on held-out Practice clips. The command builds a temporary profile from the other Practice clips. It leaves live learning data untouched. See [how to measure progress](docs/scores.md#personal-comparison).

Run `npm run score` to score your Practice clips, or `npm run score -- <folder>` for another set. Past results are in [docs/scores.md](docs/scores.md). One phrase in five is marked `test`. Use those only for reporting, never for tuning.

`tools/sentence_graph.py` rebuilds the files in `sentence/`. You only need it to change the network layout.

Open the local URL printed by Vite. Run `npm run build` to build both pages. On Mac, `./Start.command --check` runs the packaged WebKit app with simulated input, in a window that stays invisible. Serve the build at the site root on localhost or HTTPS. The Vite config enables cross-origin isolation for multi-threaded inference.

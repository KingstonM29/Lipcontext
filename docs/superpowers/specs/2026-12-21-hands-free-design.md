# Fixing a caption without the keyboard

## What the person sees

1. They mouth a phrase and pause. The caption appears.
2. If it is wrong they shake their head twice, or hold a thumb down.
3. Up to three other sentences appear in large see-through rows over the camera
   picture, with **Say it again**,
   **Fix one word** and **Remove** below. Words that differ from the caption are bold.
   The picture widens from the face to the part a hand can reach.
4. They raise a hand and point. Lines are drawn on the hand, above the rows, and a
   ring sits on the fingertip in the picture. Pinching thumb and
   index finger together clicks. The mouse and the keys 1 to 3 also work.
5. The caption changes, any text already typed in another app is replaced, the
   menu closes and lip reading continues.

A nod, or a thumb up, means the caption is right. With the menu open it closes
the menu and keeps the caption.

Lip reading pauses while the menu is open. The shake itself is never read as speech.

## Rules

- A shake counts only within 8 seconds of a finished caption. People move their
  heads while talking, so a false menu is worse than a missed shake.
- Hand tracking runs only during those 8 seconds and while the menu is open.
- Everything stays on this device. No new permission is needed.
- "Head and hand controls" is a switch, on by default, remembered.
- Look: black, white and grey only, like the rest of the app. The hand has its own
  line color, like the parts of the face. Plain words.
- The ring is where the fingertip is seen, never somewhere else. Reach is handled by
  choosing which part of the picture to show.
- The window shrinks to about 410 x 340 points while another app is in use
  (`body.dictating`). The menu must work at that size.

## Modules

All are plain ES modules in the repo root. `time` is always milliseconds.
Landmarks are MediaPipe's normalized `{x, y, z}` in the unmirrored camera image.
The page shows the camera mirrored, so screen x = 1 - camera x.

| File | Exports |
|---|---|
| `head.js` | `headPose(face, aspect)` → `{yaw, pitch, roll}` in degrees. `class HeadSigns { push({time, pose, speaking}) → "yes" \| "no" \| null; reset() }` |
| `hand.js` | `class Pointer { push({time, hand, aspect}) → {visible, x, y, pinching, clicked}; reset() }`, x and y are 0 to 1 across `area`, the part of the mirrored picture on screen. `tune(pinch)` sets personal limits. `class ThumbSigns { push({time, hand, aspect}) → "yes" \| "no" \| null; reset() }`. `hand` is 21 landmarks or null |
| `hand-calibration.js` | `class HandCapture { push({time, hand, aspect}) → {label, progress, area, step, profile?} }`, `restoreHand(saved)`. A profile is `{ area, pinch }` and is saved with the switch, under `signs` |
| `hand-panel.js` | `handPanel($, parts)`, the button and prompts for it |
| `hand-tracker.js` | `createHandTracker()` → `{ detect(video, time) → landmarks or null, close() }` |
| `answers.js` | `answers(reading, shown, limit = 3)` → `[{ text, parts: [{ text, changed }] }]`, best first, never the shown caption |
| `answers-panel.js`, `answers.css` | `makeAnswers(box)` → `{ open({ shown, options, onPick(text), onWord(), onAgain(), onRemove(), onKeep() }), close(), get isOpen, point({ visible, x, y, pinching, clicked }) }` |

`reading` is what `reader.worker.js` posts for a finished phrase, after
`flare.finish`. It gains `readings: [{ text, score }]`, best first.
`live.js`, `captions.js`, `dictation.js`, `index.html`, `live.css` and `mac/` connect the parts.

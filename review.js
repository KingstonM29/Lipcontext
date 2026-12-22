import { answers } from "./answers.js";
import { align } from "./choices.js";

// How long after a caption a sign is about it, and how long an unused menu
// stays open. Lip reading waits for the menu, so it must not stay forever.
export const WATCH = 8000,
  WAIT = 12000;
// Milliseconds between looks for a thumb. The menu follows every frame.
const GLANCE = 160;

const plain = (text) =>
  text
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[^a-z0-9' ]/g, "")
    .trim();

// The person turned these sentences down and said it again, so use the best
// reading that is new.
export function avoid(reading, rejected) {
  const no = new Set(rejected.map(plain));
  if (!no.has(plain(reading.text))) return reading;
  const other = reading.readings?.find(({ text }) => !no.has(plain(text)));
  if (!other) return reading;
  return {
    ...reading,
    text: other.text,
    phrase: undefined,
    samples: undefined,
    slots: [],
    choices: [],
    unsure: [],
  };
}

// Joins head and hand signs to the latest caption. Everything it needs is
// passed in, so the rules can be tested without a camera.
export function makeReview(parts) {
  const { panel, captions, enabled, fix, drop, say } = parts;
  const { hands, pose, head, thumbs, pointer } = parts;
  let item = null, // The caption being watched
    since = null, // The time of its first frame, then of the last activity
    looked = -Infinity,
    rejected = null;

  // Head and thumb signs are not reset here: one that is still going on would
  // count twice, and the second "no" removes the caption.
  function rest() {
    pointer.reset();
    looked = -Infinity;
  }
  function done() {
    panel.close();
    item = null;
    rest();
  }
  function rewrite(text) {
    const { line, key } = item;
    done();
    captions.rewrite(line, text, (typed) => fix(key, typed));
  }
  function again() {
    rejected = item.offered;
    rewrite("");
    say("Say it again.");
  }
  const common = {
    onAgain: again,
    onKeep: done,
    onRemove: () => rewrite(""),
    onPick: rewrite,
  };
  function ask() {
    const shown = captions.shown(item.line);
    const options = answers(item.reading, shown);
    item.offered = [shown, ...options.map((option) => option.text)];
    show(options);
  }
  function show(options) {
    const shown = captions.shown(item.line);
    since = null;
    rest();
    panel.open({ ...common, shown, options, onWord: pickWord });
    say("Point and pinch to choose. Nod to keep it.");
  }
  // What the other sentences had in place of one word, likeliest first.
  function elsewhere(words, at) {
    const shown = words.map((word) => plain(word.text));
    return (item.reading.readings ?? [])
      .map(({ text }) => align(shown, plain(text).split(" "))[at])
      .filter((word) => word && word !== shown[at]);
  }
  function pickWord() {
    const words = captions.words(item.line);
    since = null;
    panel.openWords({
      words: words.map((word) => word.text),
      onKeep: done,
      onPick(at) {
        const before = words.slice(0, at).map((word) => word.text + " "),
          after = words.slice(at + 1).map((word) => " " + word.text);
        const others = new Set([...words[at].others, ...elsewhere(words, at)]);
        const options = [...others].slice(0, 3).map((text) => ({
          text: before.join("") + text + after.join(""),
          parts: [
            { text: before.join(""), changed: false },
            { text, changed: true },
            { text: after.join(""), changed: false },
          ].filter((part) => part.text),
        }));
        item.offered.push(...options.map((option) => option.text));
        show(options);
      },
    });
  }

  return {
    // A finished caption is on screen.
    caption(line, reading, key) {
      if (panel.isOpen) return;
      item = line && { line, reading, key, offered: [] };
      since = null;
      rest();
    },
    // Use before showing a finished reading.
    next(reading) {
      if (!rejected || !reading.text) return reading;
      const no = rejected;
      rejected = null;
      return avoid(reading, no);
    },
    // Call for every camera frame. True means the lips should not be read.
    frame({ time, face, aspect, speaking, video }) {
      if (!item || (!enabled() && !panel.isOpen)) return false;
      since ??= time;
      const open = panel.isOpen;
      if (time - since > (open ? WAIT : WATCH)) {
        done();
        return false;
      }
      let sign = face
        ? head.push({ time, pose: pose(face, aspect), speaking })
        : null;
      const tracker = enabled() && hands();
      if (tracker && (open || time - looked >= GLANCE)) {
        looked = time;
        const hand = tracker.detect(video, time);
        sign ??= thumbs.push({ time, hand, aspect });
        if (open) {
          const at = pointer.push({ time, hand, aspect });
          if (at.visible) since = time;
          panel.point(at);
        }
      }
      // Pointing can choose something and close the menu.
      if (open && !panel.isOpen) return true;
      if (!sign) return open;
      if (!open) drop(item.key);
      if (sign === "yes") done();
      else if (open) again();
      else ask();
      return true;
    },
    // Moving the mouse over the menu counts as using it.
    touch() {
      since = null;
    },
    clear() {
      rejected = null;
      head.reset();
      thumbs.reset();
      if (item) done();
    },
  };
}

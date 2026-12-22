import { answers } from "./answers.js";
import { align } from "./choices.js";
import { opening } from "./sentence.js";

// How long after a caption a sign is about it, and how long an unused menu
// stays open. Lip reading waits for the menu, so it must not stay forever.
export const WATCH = 8000,
  WAIT = 12000,
  TYPING = 30000; // Longer once someone has typed something
// Milliseconds between looks for a hand. The menu, and a hand that is already
// in the picture, follow every frame.
const GLANCE = 160;

// Sentences that start as typed. `read` is a new reading of the lips that
// knew the start. Both lists are scored on their own scale, so compare each
// sentence with the best of its list.
export function startingWith(starts, known = [], read = []) {
  const best = new Map();
  for (const list of [
    known.filter(({ text }) => (text + " ").startsWith(starts)),
    read,
  ]) {
    const top = Math.max(...list.map(({ score }) => score));
    for (const { text, score } of list)
      best.set(text, Math.max(best.get(text) ?? -Infinity, score - top));
  }
  return [...best]
    .map(([text, score]) => ({ text, score }))
    .sort((a, b) => b.score - a.score);
}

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
  const { panel, captions, enabled, fix, drop, say, starting } = parts;
  const { hands, pose, head, thumbs, pointer, draw } = parts;
  let item = null, // The caption being watched
    since = null, // The time of its first frame, then of the last activity
    looked = -Infinity,
    near = false, // A hand is in the picture, so follow every frame of it
    rejected = null;

  // Head and thumb signs are not reset here: one that is still going on would
  // count twice, and the second "no" removes the caption.
  function rest() {
    pointer.reset();
    looked = -Infinity;
    near = false;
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
    item.typed = "";
    panel.open({ ...common, shown, options, onWord: pickWord, onType: type });
    say("Type how it starts, or point and pinch. Nod to keep it.");
  }
  // Someone types how the sentence starts. Matches already known show at once.
  // The lips are then read again with that start.
  async function type(text) {
    const mine = item,
      starts = opening(text);
    since = null;
    if (starts === item.typed) return;
    rest();
    item.typed = starts;
    const shown = captions.shown(item.line);
    const offer = (read, busy) => {
      const readings = starts
        ? startingWith(starts, item.reading.readings, read)
        : item.reading.readings;
      const options = answers({ readings }, shown);
      item.offered.push(...options.map((option) => option.text));
      panel.update(options, busy);
    };
    offer([], !!starts);
    if (!starts) return;
    const read = await starting(item.key, starts);
    if (item === mine && item.typed === starts && panel.isOpen)
      offer(read, false);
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
    item.typed = "";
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

  // Ask before doing something. A nod takes the first option, a shake asks to
  // say it again, and no answer means no.
  function choose({ heading, shown, options, onPick, onAgain }) {
    const pick = (at) => {
      done();
      onPick(at);
    };
    const again = () => {
      done();
      onAgain();
    };
    item = { yes: () => pick(0), no: again };
    since = null;
    rest();
    panel.openChoices({
      heading,
      shown,
      options,
      onPick: pick,
      onAgain: again,
      onKeep: done,
    });
    say("Nod for the first one, or point and pinch. Shake to say it again.");
  }

  return {
    choose,
    get isOpen() {
      return panel.isOpen;
    },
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
    frame({ time, face, aspect, speaking, video, area }) {
      if (!item || (!enabled() && !panel.isOpen)) return false;
      since ??= time;
      const open = panel.isOpen;
      // Looking down at the keys is not a nod, and typing hands do not point.
      const typing = open && !!item.typed;
      if (time - since > (typing ? TYPING : open ? WAIT : WATCH)) {
        done();
        return false;
      }
      if (typing) return true;
      let sign = face
        ? head.push({ time, pose: pose(face, aspect), speaking })
        : null;
      const tracker = enabled() && hands();
      if (tracker && (open || near || time - looked >= GLANCE)) {
        looked = time;
        const hand = tracker.detect(video, time);
        near = !!hand;
        sign ??= thumbs.push({ time, hand, aspect });
        const at = open && pointer.push({ time, hand, aspect, area });
        if (hand) draw?.(hand, at);
        if (at) {
          if (at.visible) since = time;
          panel.point({ ...at, seen: near });
        }
      }
      // Pointing can choose something and close the menu.
      if (open && !panel.isOpen) return true;
      if (!sign) return open;
      if (item.yes) {
        if (sign === "yes") item.yes();
        else item.no();
        return true;
      }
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

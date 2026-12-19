// Sentences the person says often. A finished phrase is compared with each of
// them, because choosing from a short list is easier than reading any sentence.
export const LIMIT = 200,
  LENGTH = 120;

const add = (a, b) => {
  const high = Math.max(a, b);
  return high === -Infinity
    ? high
    : high + Math.log1p(Math.exp(-Math.abs(a - b)));
};

// One phrase per line, without blanks or repeats.
export function readList(text) {
  const seen = new Set();
  return text
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => {
      const key = line.toLowerCase();
      return line && !seen.has(key) && seen.add(key);
    });
}

// What to change before a list can be saved, or null.
export function listProblem(list) {
  if (list.length > LIMIT) return `Keep it to ${LIMIT} phrases.`;
  const long = list.find((line) => line.length > LENGTH);
  if (long) return `Shorten “${long.slice(0, 40)}…”`;
  const digits = list.find((line) => /\d/.test(line));
  if (digits) return `Write numbers as words in “${digits}”`;
  const other = list.find((line) => !spell(line));
  return other ? `Use English letters in “${other}”` : null;
}

// Letters as the visual model writes them, with a mark before every word.
function spell(line) {
  const words = line
    .replaceAll("’", "'")
    .toUpperCase()
    .split(/[^A-Z']+/)
    .filter((word) => /[A-Z]/.test(word));
  return /[^\x20-\x7e’“”…–—]/.test(line) ? "" : words.map((w) => "▁" + w).join("");
}

// Every way the model's word pieces can spell the phrase. Each arc is a piece
// covering the letters from one position to another.
export function makeBook(list, tokens) {
  const ids = new Map(tokens.map((token, id) => [token, id]));
  // The first and last tokens are the blank and the end of a sentence.
  ids.delete(tokens[0]);
  ids.delete(tokens.at(-1));
  const longest = Math.max(...[...ids.keys()].map((token) => token.length));
  return list.flatMap((text) => {
    const letters = spell(text);
    const arcs = [];
    for (let from = 0; from < letters.length; from++)
      for (let to = from + 1; to <= Math.min(letters.length, from + longest); to++) {
        const id = ids.get(letters.slice(from, to));
        if (id !== undefined) arcs.push({ from, to, id });
      }
    const words = letters.split("▁").length - 1;
    return words && arcs.length ? [{ text, size: letters.length, words, arcs }] : [];
  });
}

// The log chance that the lips spell this phrase, over all timings and pieces.
export function fit(visual, n, { size, arcs }) {
  const frames = visual.length / n;
  // rest[i]: i letters are spelled and the last frame was a blank.
  // held[a]: the last frame showed piece a.
  let rest = new Float64Array(size + 1).fill(-Infinity),
    held = new Float64Array(arcs.length).fill(-Infinity);
  rest[0] = 0;
  for (let t = 0; t < frames; t++) {
    const row = t * n;
    const ended = Float64Array.from(rest);
    arcs.forEach(({ to }, a) => (ended[to] = add(ended[to], held[a])));
    const nextRest = ended.map((value) => value + visual[row]);
    const nextHeld = arcs.map(({ from, id }, a) => {
      // The same piece twice in a row needs a blank between.
      let start = rest[from];
      arcs.forEach((before, b) => {
        if (before.to === from && before.id !== id) start = add(start, held[b]);
      });
      return add(start, held[a]) + visual[row + id];
    });
    rest = nextRest;
    held = Float64Array.from(nextHeld);
  }
  let total = rest[size];
  arcs.forEach(({ to }, a) => {
    if (to === size) total = add(total, held[a]);
  });
  return total;
}

// free is the log chance of the best unrestricted spelling. A phrase must fit
// almost as well, and clearly better than any other phrase. These limits are
// careful guesses until they are tuned on silent recordings.
const PER_WORD = 1.5,
  AHEAD = 1;
export function findPhrase(visual, n, book, free) {
  let best = null,
    second = -Infinity;
  for (const phrase of book) {
    const score = fit(visual, n, phrase);
    if (!best || score > best.score) {
      second = best?.score ?? -Infinity;
      best = { text: phrase.text, words: phrase.words, score };
    } else second = Math.max(second, score);
  }
  if (!best || free - best.score > Math.max(2, PER_WORD * best.words)) return null;
  return best.score - second >= AHEAD ? best.text : null;
}

// A caption that shows the phrase exactly as it was saved.
export function asCaption(phrase, reading) {
  const words = phrase.split(" ");
  return {
    ...reading,
    phrase,
    text: words.map((w) => w.toLowerCase().replace(/[^a-z']/g, "") || w).join(" "),
    slots: [],
    unsure: [],
    choices: reading.text?.split(" ").length === words.length
      ? words.map((_, i) => [
          reading.text.split(" ")[i],
          ...(reading.choices?.[i] ?? []),
        ])
      : [],
  };
}

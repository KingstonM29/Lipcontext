// Align the winning sentence's word pieces to the video. Odd states emit a
// piece, even states emit blank. Repeated pieces need an intervening blank.
export function alignPieces(visual, size, ids) {
  const frames = visual.length / size,
    states = ids.length * 2 + 1;
  if (!ids.length || ids.length > frames || !Number.isInteger(frames))
    return null;
  const back = new Uint8Array(frames * states);
  let last = new Float64Array(states).fill(-Infinity);
  last[0] = 0;
  for (let t = 0; t < frames; t++) {
    const next = new Float64Array(states);
    for (let s = 0; s < states; s++) {
      const id = s % 2 ? ids[s >> 1] : 0;
      let prev = s;
      if (s && last[s - 1] > last[prev]) prev = s - 1;
      if (id && s >= 3 && id !== ids[(s >> 1) - 1] && last[s - 2] > last[prev])
        prev = s - 2;
      next[s] = last[prev] + visual[t * size + id];
      back[t * states + s] = s - prev;
    }
    last = next;
  }
  let s = last.at(-1) > last.at(-2) ? states - 1 : states - 2;
  if (!Number.isFinite(last[s])) return null;
  const spans = ids.map(() => [frames, -1]);
  for (let t = frames - 1; t >= 0; t--) {
    if (s % 2) {
      const span = spans[s >> 1];
      span[0] = t;
      if (span[1] < 0) span[1] = t;
    }
    s -= back[t * states + s];
  }
  return spans;
}

const DIM = 256;
export function signatures({ visual, features, tokens, motion }, best) {
  if (!best?.ids || features.length !== (visual.length / tokens.length) * 768)
    return [];
  const spans = alignPieces(visual, tokens.length, best.ids);
  if (!spans) return [];
  const groups = [];
  best.ids.forEach((id, i) => {
    const piece = tokens[id];
    if (!groups.length || piece.startsWith("▁"))
      groups.push({ word: "", start: spans[i][0] });
    groups.at(-1).word += piece.replace("▁", "").toLowerCase();
    groups.at(-1).end = spans[i][1];
  });
  const words = groups.filter((g) => g.word);
  if (
    words.length !== best.words.length ||
    words.some((g, i) => g.word !== best.words[i].word)
  )
    return [];
  return words.map(({ start, end }) => {
    // Pool a small neighborhood of the emission, then fold the 768 encoder
    // channels into 256 and quantize. No image or sentence is retained.
    const vec = new Float32Array(DIM);
    for (
      let t = Math.max(0, start - 1);
      t <= Math.min(end + 1, features.length / 768 - 1);
      t++
    )
      for (let j = 0; j < DIM; j++) {
        const k = t * 768 + j;
        vec[j] += features[k] - features[k + DIM] + features[k + 2 * DIM];
      }
    const max = Math.max(...vec.map(Math.abs));
    if (!max || !Number.isFinite(max)) return null;
    const v = Array.from(vec, (x) => Math.round((127 * x) / max));
    const points = [-2, -1, 0, 1, 2].map(
      (i) =>
        motion?.[
          Math.round((start + end) / 2 + i * Math.max(1, (end - start + 2) / 4))
        ],
    );
    const m = points.every(Boolean)
      ? points.flat().map((x) => Math.round(100 * Math.max(-2, Math.min(2, x))))
      : null;
    return { v, m };
  });
}

const validWord = (w) =>
  typeof w === "string" && /^[a-z]+(?:'[a-z]+)*$/.test(w) && w.length <= 40;
function validSample(sample) {
  const valid = (a, n, bound) =>
    Array.isArray(a) &&
    a.length === n &&
    a.every((x) => Number.isInteger(x) && Math.abs(x) <= bound);
  return (
    valid(sample?.v, DIM, 127) &&
    sample.v.some(Boolean) &&
    (sample.m === null || valid(sample.m, 10, 200))
  );
}
function similarity(a, b) {
  let aa = 0,
    bb = 0,
    ab = 0;
  for (let i = 0; i < DIM; i++) {
    aa += a.v[i] ** 2;
    bb += b.v[i] ** 2;
    ab += a.v[i] * b.v[i];
  }
  let score = ab / Math.sqrt(aa * bb);
  if (a.m && b.m) {
    const distance = Math.sqrt(
      a.m.reduce((sum, x, i) => sum + (x - b.m[i]) ** 2, 0) / 10,
    );
    score -= Math.min(0.2, distance / 250);
  }
  return score;
}

const LIMIT = 256;
export class Examples {
  constructor(saved = []) {
    this.items = Array.isArray(saved)
      ? saved
          .slice(-LIMIT)
          .filter((e) => validWord(e?.word) && validSample(e.sample))
      : [];
  }
  // A second edit to one occurrence replaces its label. The reference only
  // lives on that caption and is never used to identify the person.
  teach(previous, word, sample, original) {
    this.items = this.items.filter((item) => item !== previous);
    word = word.trim().toLowerCase().replaceAll("’", "'");
    if (!validWord(word) || !validSample(sample)) return null;
    const same = this.items.filter((e) => e.word === word);
    if (same.length >= 8) this.items.splice(this.items.indexOf(same[0]), 1);
    const entry = {
      word,
      sample,
      original: validWord(original) && original !== word ? original : null,
    };
    this.items.push(entry);
    if (this.items.length > LIMIT) this.items.shift();
    return entry;
  }
  match(sample) {
    if (!validSample(sample)) return null;
    const byWord = new Map();
    for (const { word, sample: other } of this.items) {
      const score = similarity(sample, other);
      if (!byWord.has(word)) byWord.set(word, []);
      byWord.get(word).push(score);
    }
    const ranked = Array.from(byWord, ([word, scores]) => {
      scores.sort((a, b) => b - a);
      return { word, first: scores[0], second: scores[1] ?? -1 };
    }).sort((a, b) => b.first - a.first);
    const top = ranked[0];
    if (!top || top.first < 0.72) return null;
    return {
      word: top.word,
      strong:
        top.second >= 0.76 && top.second - (ranked[1]?.first ?? 0) >= 0.06,
    };
  }
  // For a recurring error the correct spelling may never make the beam.
  // Require two much closer examples of this exact substitution.
  recurring(sample, original, word) {
    const safe = (w) =>
      /^[a-z]{2,}$/.test(w) &&
      !/^(no|not|never|none|neither|nor|without|nothing|nobody|nowhere)$/.test(
        w,
      );
    if (!safe(original) || !safe(word) || word === original) return false;
    return (
      this.items.filter(
        (e) =>
          e.word === word &&
          e.original === original &&
          similarity(sample, e.sample) >= 0.88,
      ).length >= 2
    );
  }
  suggest(reading, samples) {
    const suggestions = [],
      hints = [],
      words = reading.text.split(" ");
    samples.forEach((sample, i) => {
      const match = this.match(sample);
      if (!match) return;
      hints[i] = match.word;
      // Require a close alternative or a repeated correction of exactly this word.
      const slot = reading.slots.find((s) => s.index === i);
      if (
        match.strong &&
        reading.unsure?.includes(i) &&
        (slot?.options.some((o) => o.word === match.word && o.gap <= 1.5) ||
          this.recurring(sample, words[i], match.word))
      )
        suggestions.push({ index: i, word: match.word });
    });
    return { suggestions, hints };
  }
}

// A language correction always takes priority over a personal suggestion.
export function personalize(original, corrected, suggestions = []) {
  const before = original.split(" "),
    after = corrected.split(" ");
  for (const { index, word } of suggestions)
    if (before[index] === after[index]) after[index] = word;
  return after.join(" ");
}

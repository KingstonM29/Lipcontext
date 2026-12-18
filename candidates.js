// The visual model emits CTC log probabilities. Keep the probability of
// ending on blank separate so e.g. L, blank, L can still spell two Ls.
const add = (a, b) =>
  a === -Infinity
    ? b
    : b === -Infinity
      ? a
      : Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));

export function beamSearch(logits, tokens, limit = 20) {
  const n = tokens.length;
  let beam = [{ key: "", last: 0, blank: 0, letter: -Infinity, score: 0 }];
  for (let row = 0; row < logits.length; row += n) {
    let best = -Infinity;
    for (let i = 0; i < n - 1; i++) best = Math.max(best, logits[row + i]);
    const ids = [];
    for (let i = 1; i < n - 1; i++)
      if (logits[row + i] >= best - 6) ids.push(i);
    ids.sort((a, b) => logits[row + b] - logits[row + a]);
    const next = new Map();
    function extend(key, last, blank, letter) {
      const prev = next.get(key);
      if (prev) {
        blank = add(prev.blank, blank);
        letter = add(prev.letter, letter);
      }
      const score = add(blank, letter);
      if (Number.isFinite(score))
        next.set(key, { key, last, blank, letter, score });
    }
    for (const path of beam) {
      const repeat = path.last
        ? path.letter + logits[row + path.last]
        : -Infinity;
      extend(path.key, path.last, path.score + logits[row], repeat);
      for (const id of ids.slice(0, 8)) {
        const base = id === path.last ? path.blank : path.score;
        extend(path.key + "," + id, id, -Infinity, base + logits[row + id]);
      }
    }
    beam = [...next.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }
  return beam.map(({ key, score }) => ({
    text: key
      .split(",")
      .slice(1)
      .map((i) => tokens[i])
      .join("")
      .replaceAll("▁", " ")
      .trim()
      .toLowerCase(),
    score,
  }));
}

// Compare only substitutions in otherwise identical captions. Never let a
// language model insert, delete or freely generate a word.
export function alternatives(text, paths) {
  const words = text.split(" ");
  const baseline = paths.find((p) => p.text === text);
  if (!baseline || !text) return [];
  const slots = new Map();
  const eligible = (w) =>
    /^[a-z]{2,}$/.test(w) &&
    !/^(no|not|never|none|neither|nor|without)$/.test(w);
  for (const path of paths) {
    const gap = baseline.score - path.score;
    if (gap > 2.5) continue;
    const other = path.text.split(" ");
    if (other.length !== words.length) continue;
    const index = words.findIndex((w, i) => w !== other[i]);
    if (index < 0 || !eligible(words[index]) || !eligible(other[index]))
      continue;
    if (other.some((w, i) => i !== index && w !== words[i])) continue;
    if (!slots.has(index)) slots.set(index, new Map());
    const options = slots.get(index);
    if (!options.has(other[index])) options.set(other[index], Math.max(0, gap));
  }
  return [...slots].map(([index, options]) => ({
    index,
    options: [...options].map(([word, gap]) => ({ word, gap })),
  }));
}

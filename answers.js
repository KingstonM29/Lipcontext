// Other sentences to offer when a caption is wrong.
import { align } from "./choices.js";
import { errors, normalize } from "./score.js";

const distance = (a, b) => errors(a, b).errors;

function compare(text, shown) {
  const words = text.split(" ").filter(Boolean);
  const before = align(words.map(normalize), normalize(shown).split(" "));
  return words.map((word, i) => ({
    text: word,
    changed: before[i] !== normalize(word),
  }));
}

// The likeliest other reading comes first. If a saved phrase replaced the free
// reading, that is the one. Each later pick is the sentence that brings the
// offer closest to every reading, counted by how likely each is, so a near
// copy of an earlier pick adds little.
export function answers(reading, shown, limit = 3) {
  const seen = new Set(["", normalize(shown)]);
  const options = (reading?.readings ?? []).filter(({ text }) => {
    const key = normalize(text);
    return !seen.has(key) && seen.add(key);
  });
  const chance = options.map((o) => Math.exp(o.score - options[0].score));
  const apart = options.map((a) =>
    options.map((b) => distance(a.text, b.text)),
  );
  let left = options.map((o) => distance(o.text, shown));
  const gain = (i) =>
    left.reduce((sum, d, j) => sum + chance[j] * Math.max(0, d - apart[i][j]), 0);
  const rest = options.map((_, i) => i);
  const picked = [];
  while (picked.length < limit && rest.length) {
    const best = picked.length
      ? rest.reduce((a, b) => (gain(b) > gain(a) ? b : a))
      : 0;
    rest.splice(rest.indexOf(best), 1);
    left = left.map((d, j) => Math.min(d, apart[best][j]));
    picked.push(options[best].text);
  }
  return picked.map((text) => ({ text, parts: compare(text, shown) }));
}

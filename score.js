// Word error rate: the edits needed to turn a guess into the real sentence,
// divided by the number of real words. Lower is better.
export const normalize = (text) =>
  text
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

export function errors(reference, guess) {
  const split = (text) => normalize(text).split(" ").filter(Boolean);
  const a = split(reference),
    b = split(guess);
  let row = b.map((_, j) => j + 1);
  row.unshift(0);
  a.forEach((word, i) => {
    const next = [i + 1];
    b.forEach((other, j) =>
      next.push(
        Math.min(row[j] + (word !== other), row[j + 1] + 1, next[j] + 1),
      ),
    );
    row = next;
  });
  return { errors: row.at(-1), words: a.length };
}

// Resample whole clips to show how much the score could move by chance.
// The fixed seed makes two runs on the same guesses print the same range.
export function summarize(results, rounds = 2000) {
  const rate = (items) =>
    (100 * items.reduce((n, r) => n + r.errors, 0)) /
    items.reduce((n, r) => n + r.words, 0);
  let seed = 1;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const samples = Array.from({ length: rounds }, () =>
    rate(results.map(() => results[Math.floor(random() * results.length)])),
  ).sort((a, b) => a - b);
  return {
    wer: rate(results),
    low: samples[Math.floor(rounds * 0.025)],
    high: samples[Math.floor(rounds * 0.975)],
    clips: results.length,
  };
}

// Words the lip reader also considered, for fixing a caption by hand.

// Match two sentences word by word. Returns the other sentence's word at
// each position, or null where it has none.
export function align(a, b) {
  const cost = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) cost[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      cost[i][j] = Math.min(
        cost[i - 1][j - 1] + (a[i - 1] !== b[j - 1]),
        cost[i - 1][j] + 1,
        cost[i][j - 1] + 1,
      );
  const match = Array(a.length).fill(null);
  let i = a.length,
    j = b.length;
  while (i && j) {
    if (cost[i][j] === cost[i - 1][j - 1] + (a[i - 1] !== b[j - 1]))
      match[--i] = b[--j];
    else if (cost[i][j] === cost[i - 1][j] + 1) i--;
    else j--;
  }
  return match;
}

// readings: {text, score}[], best first. Returns a few other words for each
// word of the best reading, most likely first.
export function choices(readings, limit = 5) {
  const split = readings.map(({ text }) => text.split(" ").filter(Boolean));
  if (!split.length) return [];
  const votes = split[0].map(() => new Map());
  split.slice(1).forEach((other, k) => {
    const share = Math.exp(readings[k + 1].score - readings[0].score);
    align(split[0], other).forEach((word, i) => {
      // Half-spelled words often end as one letter. Only two are real words.
      if (word === null || word === split[0][i]) return;
      if (word.length > 1 || word === "a" || word === "i")
        votes[i].set(word, (votes[i].get(word) ?? 0) + share);
    });
  });
  return votes.map((found) =>
    [...found]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([word]) => word),
  );
}

// An empty fix removes the word.
export const applyFixes = (text, fixes) =>
  text
    .split(" ")
    .map((word, i) => fixes.get(i) ?? word)
    .filter(Boolean)
    .join(" ");

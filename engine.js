// Normalize distances by interocular distance to reduce camera-scale effects.
export function features(face) {
  const distance = (i, j) =>
    Math.hypot(face[i].x - face[j].x, face[i].y - face[j].y);
  const scale = distance(33, 263);
  return [
    [61, 291],
    [13, 14],
    [0, 17],
    [78, 308],
    [82, 87],
    [312, 317],
    [152, 1],
  ].map(([i, j]) => distance(i, j) / scale);
}

// Dynamic time warping tolerates differences in speaking speed.
export function distance(a, b) {
  let prev = Array(b.length + 1).fill(Infinity);
  prev[0] = 0;
  for (const frame of a) {
    const row = [Infinity];
    b.forEach((other, j) => {
      const cost = Math.hypot(...frame.map((x, i) => x - other[i]));
      row.push(cost + Math.min(prev[j], prev[j + 1], row[j]));
    });
    prev = row;
  }
  return prev[b.length] / (a.length + b.length);
}

export function compare(clip, samples) {
  return Object.entries(samples)
    .map(([word, examples]) => ({
      word,
      gap: Math.min(...examples.map((example) => distance(clip, example))),
    }))
    .sort((a, b) => a.gap - b.gap);
}

// Cap the language bonus so a very different motion cannot win on text alone.
export function rank(matches, logits) {
  const best = Math.max(...matches.map((m) => logits[m.word]));
  return matches
    .map((m) => ({
      ...m,
      score: -m.gap + 0.003 * Math.max(-5, logits[m.word] - best),
    }))
    .sort((a, b) => b.score - a.score);
}

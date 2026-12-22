// Read a whole phrase one word piece at a time. Each step weighs the decoder
// (lips plus the words so far), the visual model's own spelling of the phrase,
// and optionally a language model. This is ESPnet's joint beam search.
const add = (a, b) => {
  const high = Math.max(a, b);
  return high === -Infinity
    ? high
    : high + Math.log1p(Math.exp(-Math.abs(a - b)));
};

function top(scores, count) {
  const best = [];
  for (let i = 0; i < scores.length; i++) {
    if (best.length === count && scores[i] <= scores[best.at(-1)]) continue;
    let at = best.length;
    while (at && scores[best[at - 1]] < scores[i]) at--;
    best.splice(at, 0, i);
    if (best.length > count) best.pop();
  }
  return best;
}

// The chance that the lips spell this prefix, however the phrase ends. Paths
// ending on a blank are kept apart so that doubled pieces still count.
function start(visual, size) {
  const frames = visual.length / size;
  const letter = new Float64Array(frames).fill(-Infinity);
  const blank = new Float64Array(frames);
  for (let t = 0, sum = 0; t < frames; t++)
    blank[t] = sum += visual[t * size];
  return { letter, blank, score: 0, count: 0, last: -1 };
}
function extend(visual, size, path, id) {
  const frames = visual.length / size;
  if (id === size - 1)
    return { score: add(path.letter[frames - 1], path.blank[frames - 1]) };
  const letter = new Float64Array(frames).fill(-Infinity);
  const blank = new Float64Array(frames).fill(-Infinity);
  const from = Math.max(path.count, 1);
  if (!path.count) letter[0] = visual[id];
  let score = letter[from - 1];
  for (let t = from; t < frames; t++) {
    const before =
      id === path.last
        ? path.blank[t - 1]
        : add(path.letter[t - 1], path.blank[t - 1]);
    const here = visual[t * size + id];
    letter[t] = add(letter[t - 1], before) + here;
    blank[t] = add(letter[t - 1], blank[t - 1]) + visual[t * size];
    score = add(score, before + here);
  }
  return { letter, blank, score, count: path.count + 1, last: id };
}

// How a sentence starts, typed by the person. Only letters can match a reading.
// A space at the end means that the last word is finished.
export const opening = (typed) =>
  typed
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[^a-z' ]/g, "")
    .replace(/ +/g, " ")
    .trimStart();

// decoder and language take the newest piece of every beam and which earlier
// beam it continues, and return log probabilities for every next piece.
// The defaults scored best on the 261 tuning clips.
export async function search({
  visual,
  size,
  decoder,
  language,
  beam = 10,
  visualWeight = 0.1,
  languageWeight = 0.2,
  starts = "", // from opening()
  tokens,
}) {
  const frames = visual.length / size,
    end = size - 1;
  if (!frames) return [];
  const want = starts && " " + starts;
  const spelled =
    want && tokens.map((t) => t.replaceAll("▁", " ").toLowerCase());
  // Whether a piece can follow in a sentence that starts as typed.
  const fits = (text, id) => {
    if (id === end) return text.startsWith(want.trimEnd());
    const longer = text + spelled[id];
    return longer.startsWith(want) || want.startsWith(longer);
  };
  let beams = [
    {
      ids: [],
      sure: [],
      score: 0,
      path: start(visual, size),
      parent: 0,
      text: "",
    },
  ];
  const done = [];
  for (let step = 0; step <= frames; step++) {
    const newest = beams.map((b) => b.ids.at(-1) ?? end);
    const parents = beams.map((b) => b.parent);
    const seen = await decoder(newest, parents);
    const known = language && (await language(newest, parents));
    const next = [];
    beams.forEach((from, b) => {
      const scores = new Float64Array(size);
      for (let i = 0; i < size; i++)
        scores[i] =
          (1 - visualWeight) * seen[b * size + i] +
          (known ? languageWeight * known[b * size + i] : 0);
      scores[0] = -Infinity;
      if (want && !from.text.startsWith(want))
        for (let i = 1; i < size; i++)
          if (!fits(from.text, i)) scores[i] = -Infinity;
      const choices =
        step === frames ? [end] : top(scores, Math.ceil(beam * 1.5));
      for (const id of choices) {
        if (scores[id] === -Infinity) continue;
        const path = extend(visual, size, from.path, id);
        next.push({
          from,
          id,
          path,
          parent: b,
          chance: seen[b * size + id],
          score:
            from.score +
            scores[id] +
            visualWeight * (path.score - from.path.score),
        });
      }
    });
    next.sort((a, b) => b.score - a.score);
    beams = [];
    for (const { from, id, path, parent, chance, score } of next.slice(0, beam)) {
      if (!Number.isFinite(score)) continue;
      const sure = [...from.sure, Math.exp(chance)];
      if (id === end) done.push({ ids: from.ids, sure, score });
      else
        beams.push({
          ids: [...from.ids, id],
          sure,
          score,
          path,
          parent,
          text: want && from.text + spelled[id],
        });
    }
    // Scores only fall, so nothing unfinished can overtake a better ending.
    const best = Math.max(...done.map((d) => d.score));
    if (!beams.length || best > beams[0].score) break;
  }
  return done.sort((a, b) => b.score - a.score);
}

export function words({ ids, sure }, tokens) {
  const out = [];
  ids.forEach((id, i) => {
    const piece = tokens[id];
    if (!out.length || piece.startsWith("▁")) out.push({ word: "", sure: 1 });
    const word = out.at(-1);
    word.word += piece.replace("▁", "").toLowerCase();
    word.sure = Math.min(word.sure, sure[i]);
  });
  return out.filter((w) => w.word);
}

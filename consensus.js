// Minimum Bayes risk decoding over the two models' completed sentences.
// Choose a whole hypothesis with low expected edit distance to both beams.
// FLARE returns length-normalized log scores. Restore an approximate common
// scale within that beam, then mix the two distributions using weights chosen on the tune clips.
import { errors } from "./score.js";
import { choices } from "./choices.js";
import { alternatives } from "./candidates.js";

function distribution(beam, scale, share) {
  const weights = beam.map(([s]) => Math.exp((s - beam[0][0]) * scale));
  const sum = weights.reduce((a, b) => a + b, 0);
  return beam.map(([, text], i) => ({
    text,
    probability: (weights[i] / sum) * share,
  }));
}

export function consensus(auto, flare) {
  if (!auto?.length || !flare?.length) return [];
  const valid = ([s, text]) =>
    Number.isFinite(s) && typeof text === "string" && text.trim();
  const a = auto.filter(valid),
    f = flare.filter(valid);
  if (!a.length || !f.length) return [];
  const votes = [
    ...distribution(a, 1, 0.45),
    ...distribution(f, f[0][1].split(" ").length + 1, 0.55),
  ];
  const unique = [...new Set(votes.map((v) => v.text))];
  return unique
    .map((text) => {
      const risk = votes.reduce(
        (r, v) => r + v.probability * errors(text, v.text).errors,
        0,
      );
      const chance = votes.reduce(
        (sum, v) => sum + (v.text === text ? v.probability : 0),
        0,
      );
      return { text, score: -risk * 5, chance };
    })
    .sort((x, y) => y.score - x.score);
}

export function combine(reading, flare) {
  if (reading.phrase || !reading.text) return reading;
  const paths = consensus(reading.beam, flare);
  if (!paths.length) return reading;
  const text = paths[0].text;
  const original = reading.text.split(" "),
    words = text.split(" ");
  const same = text === reading.text;
  const slots = same ? reading.slots : alternatives(text, paths);
  const options = choices(paths);
  const unsure = [];
  const samples = words.map((word, i) => {
    const aligned = words.length === original.length && word === original[i];
    if (
      !aligned ||
      reading.unsure.includes(i) ||
      slots.some((slot) => slot.index === i)
    )
      unsure.push(i);
    if (aligned)
      options[i] = [
        ...new Set([...options[i], ...(reading.choices[i] ?? [])]),
      ].slice(0, 5);
    return aligned ? reading.samples?.[i] : null;
  });
  // Risk favours sentences close to all the others. For offering a few to pick
  // from, how likely each one is alone finds the right one more often.
  const readings = paths
    .map(({ text, chance }) => ({ text, score: Math.log(chance) }))
    .sort((a, b) => b.score - a.score);
  return {
    text,
    slots,
    choices: options,
    unsure,
    samples,
    readings,
    combined: true,
  };
}

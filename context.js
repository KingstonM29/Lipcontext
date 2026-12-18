// Work from the original words for every mask so guesses don't cascade.
export async function correct({ text, slots, history = "" }, score) {
  const words = text.split(" ");
  const revised = words.slice();
  const prefix = history.trim().split(/\s+/).filter(Boolean).slice(-16);
  if (prefix.length + words.length < 3) return text;
  for (const { index, options } of slots.slice(0, 3)) {
    const original = words[index];
    const masked = words.slice();
    masked[index] = "_";
    // The visual model emits no punctuation. Give BERT a sentence
    // boundary, but preserve unfinished noun phrases across a pause.
    const previous = prefix.join(" ");
    const separator = !previous
      ? ""
      : /\b(a|an|the|my|your|our|their|his|her|and|or|to|of|in|on|at)$/.test(
            previous,
          )
        ? " "
        : ". ";
    const sentence = previous + separator + masked.join(" ") + ".";
    const logits = await score(sentence, [
      original,
      ...options.map((o) => o.word),
    ]);
    let best = 1.2;
    for (const { word, gap } of options) {
      // Require clear language evidence, then subtract the visual penalty.
      const gain = Math.min(7, logits[word] - logits[original]) * 0.65 - gap;
      if (gap <= 2.5 && gain > best) {
        revised[index] = word;
        best = gain;
      }
    }
  }
  return revised.join(" ");
}

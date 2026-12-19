import { phrases } from "./phrases.js";

// The same movement test as the live segmenter, so practice clips start and
// end the way live captions do.
const moved = (a, b) =>
  Math.abs(a.gap - b.gap) > 0.035 || Math.abs(a.width - b.width) > 0.055;
function movement(frames) {
  const moving = frames.filter((frame, i) => {
    for (let j = i - 1; j >= 0 && frame.time - frames[j].time < 220; j--)
      if (moved(frame, frames[j])) return true;
    return false;
  });
  return moving.length ? [moving[0].time, moving.at(-1).time] : null;
}

export function trim(frames) {
  const span = movement(frames);
  if (!span) return [];
  return frames.filter(
    ({ time }) => time >= span[0] - 360 && time <= span[1] + 620,
  );
}

// Returns what to change, or null when the take is usable.
export function problem(frames) {
  if (frames.length < 2)
    return "Lipcontext could not see your mouth. Face the camera and try again.";
  const kept = trim(frames);
  if (kept.length < 10)
    return "Too little movement. Mouth the whole phrase, then stop.";
  const gaps = kept.slice(1).map((f, i) => f.time - kept[i].time);
  if (Math.max(...gaps) > 320)
    return "The camera lost your mouth partway. Stay in view and try again.";
  const length = kept.at(-1).time - kept[0].time;
  if (rate(kept) < 20)
    return "The camera is too slow. Add more light, close other camera apps and try again.";
  if (length > 12000) return "That take is too long. Mouth only the phrase.";
  return null;
}

export const rate = (frames) =>
  (1000 * (frames.length - 1)) / (frames.at(-1).time - frames[0].time);

// Clip ids start with the phrase id, so progress survives a restart.
export function nextPhrase(clips) {
  const count = new Map();
  for (const { id } of clips) {
    const phrase = id.split("-")[0];
    count.set(phrase, (count.get(phrase) ?? 0) + 1);
  }
  const takes = (phrase) => count.get(phrase.id) ?? 0;
  return phrases.reduce((best, p) => (takes(p) < takes(best) ? p : best));
}

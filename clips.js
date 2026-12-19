import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PIXELS } from "./speech.js";

// Practice recordings and benchmark clips share one format: a JSON file with
// the sentence and frame times, beside a .bin of 88x88 grayscale frames.
export function readClips(dir) {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  if (!names.length) throw Error("No clips in " + dir);
  return names.map((name) => {
    const { id, text, group, times } = JSON.parse(
      readFileSync(join(dir, name), "utf8"),
    );
    const file = name.replace(/json$/, "bin");
    let pixels;
    try {
      pixels = readFileSync(join(dir, file));
    } catch {
      throw Error("Missing recording " + file);
    }
    if (pixels.length !== times.length * PIXELS)
      throw Error("Damaged recording " + file);
    const frames = times.map((time, i) => ({
      time,
      pixels: pixels.subarray(i * PIXELS, (i + 1) * PIXELS),
    }));
    return { id, text, group, frames };
  });
}

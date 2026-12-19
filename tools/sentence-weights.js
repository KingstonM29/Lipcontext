// Build the sentence reader's weight files from the published checkpoints.
// Downloads only the byte ranges needed, then stores weights in 8 bits.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SOURCES = {
  reader:
    "https://huggingface.co/Amanvir/LRS3_V_WER19.1/resolve/c0b413f56b164565865a63f00774ee55a9738cc5/model.pth",
  language:
    "https://huggingface.co/Amanvir/lm_en_subword/resolve/f4e39b6d0904b2a900c53a2fff0377796c797bdc/model.pth",
};

// Each row of the checkpoint belongs to one output (or one word).
function peaks(values, rows, columns) {
  return Float32Array.from({ length: rows }, (_, r) => {
    let peak = 0;
    for (let c = 0; c < columns; c++)
      peak = Math.max(peak, Math.abs(values[r * columns + c]));
    return (peak || 1) / 127;
  });
}

export function fill({ size, weights }, read) {
  const out = new Uint8Array(size);
  for (const [kind, offset, shape, at] of weights) {
    const bytes = read(offset, 4 * shape.reduce((a, b) => a * b, 1));
    if (kind === "float") {
      out.set(bytes, at);
      continue;
    }
    const values = new Float32Array(bytes.slice().buffer);
    const [rows, columns] = shape;
    const scale = peaks(values, rows, columns);
    if (kind === "scale") {
      out.set(new Uint8Array(scale.buffer), at);
      continue;
    }
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++)
        out[at + (kind === "matrix" ? c * rows + r : r * columns + c)] =
          Math.floor(values[r * columns + c] / scale[r] + 0.5);
  }
  return out;
}

async function download(url, start, end) {
  const step = 16 << 20;
  const out = new Uint8Array(end - start);
  for (let at = start; at < end; at += step) {
    const last = Math.min(end, at + step) - 1;
    for (let attempt = 0; ; attempt++) {
      try {
        const reply = await fetch(url, { headers: { Range: `bytes=${at}-${last}` } });
        if (reply.status !== 206) throw Error("Download failed: " + reply.status);
        const part = new Uint8Array(await reply.arrayBuffer());
        if (part.length !== last + 1 - at) throw Error("Download was cut short");
        out.set(part, at - start);
        break;
      } catch (error) {
        if (attempt === 2) throw error;
      }
    }
    const done = Math.round((100 * (last + 1 - start)) / (end - start));
    process.stdout.write(`\r  ${done}% of ${Math.round((end - start) / 1e6)} MB`);
  }
  process.stdout.write("\n");
  return out;
}

async function main(folder) {
  const here = new URL("../sentence/", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("weights.json", here)));
  const sums = JSON.parse(readFileSync(new URL("sums.json", here)));
  const sum = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const path = (name) => `${folder}/${name}.bin`;
  mkdirSync(folder, { recursive: true });
  const missing = Object.keys(manifest).filter(
    (name) => !existsSync(path(name)) || sum(readFileSync(path(name))) !== sums[name],
  );
  for (const source of Object.keys(SOURCES)) {
    const names = missing.filter((name) => manifest[name].source === source);
    if (!names.length) continue;
    const weights = names.flatMap((name) => manifest[name].weights);
    const end = ([, offset, shape]) => offset + 4 * shape.reduce((a, b) => a * b, 1);
    const first = Math.min(...weights.map((w) => w[1]));
    const last = Math.max(...weights.map(end));
    console.log(`Downloading ${source} weights`);
    const bytes = await download(SOURCES[source], first, last);
    for (const name of names) {
      const out = fill(manifest[name], (offset, length) =>
        bytes.subarray(offset - first, offset - first + length),
      );
      if (sum(out) !== sums[name])
        throw Error(`${name} weights do not match their checksum: ${sum(out)}`);
      writeFileSync(path(name) + ".part", out);
      renameSync(path(name) + ".part", path(name));
    }
  }
  for (const name of Object.keys(manifest)) console.log(`${path(name)}: OK`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await main(process.argv[2] ?? "public/models/sentence");

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readClips } from "./clips.js";
import { PIXELS } from "./speech.js";

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "lipcontext-"));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}
const meta = { id: "a", text: "hi", group: "test", times: [0, 40] };

test("saved clips read back with their times and pixels", (t) => {
  const dir = folder(t);
  writeFileSync(join(dir, "a.json"), JSON.stringify(meta));
  writeFileSync(join(dir, "a.bin"), new Uint8Array(2 * PIXELS).fill(7, PIXELS));
  const [clip] = readClips(dir);
  assert.equal(clip.text, "hi");
  assert.equal(clip.group, "test");
  assert.deepEqual(
    clip.frames.map((f) => [f.time, f.pixels.length, f.pixels[0]]),
    [
      [0, PIXELS, 0],
      [40, PIXELS, 7],
    ],
  );
});

test("a damaged or missing recording is named", (t) => {
  const dir = folder(t);
  writeFileSync(join(dir, "a.json"), JSON.stringify(meta));
  assert.throws(() => readClips(dir), /a\.bin/);
  writeFileSync(join(dir, "a.bin"), new Uint8Array(PIXELS));
  assert.throws(() => readClips(dir), /a\.bin/);
});

test("an empty folder explains itself", (t) => {
  assert.throws(() => readClips(folder(t)), /No clips/);
});

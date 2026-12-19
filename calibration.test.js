import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fit,
  calibrated,
  geometry,
  issue,
  restoreCalibration,
  movement,
} from "./calibration.js";
import { Segmenter } from "./speech.js";

function face({
  span = 100,
  yaw = 0,
  roll = 0,
  chin = 0,
  forward = 0,
  opening = 0,
} = {}) {
  const f = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  function set(id, x, y, z = 0) {
    const u = x * Math.cos(yaw) + z * Math.sin(yaw);
    const depth = -x * Math.sin(yaw) + z * Math.cos(yaw);
    f[id] = {
      x: 0.5 + ((u * Math.cos(roll) - y * Math.sin(roll)) * span) / 1280,
      y: 0.4 + ((u * Math.sin(roll) + y * Math.cos(roll)) * span) / 720,
      z: (depth * span) / 1280,
    };
  }
  set(10, 0, -0.6);
  set(33, -0.7, 0);
  set(133, -0.3, 0);
  set(362, 0.3, 0);
  set(263, 0.7, 0);
  set(468, -0.5, 0);
  set(473, 0.5, 0);
  set(13, 0, 1 - opening / 2, -forward);
  set(14, 0, 1 + opening / 2, -forward);
  set(61, -0.4, 1);
  set(291, 0.4, 1);
  set(152, 0, 1.5 + chin);
  return geometry(f, 1280, 720);
}
const samples = Array.from({ length: 45 }, () => face());
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + " != " + y);
test("known scale, focal length and distance follow similar triangles", () => {
  const b = fit(samples, { pd: 60, cm: 60 });
  near(b.focalPx, 1000);
  const m = calibrated(face({ span: 150, opening: 0.1 }), b);
  near(m.cm, 40);
  near(m.open, 6);
  near(m.width, 48);
});
test("roll and moderate yaw do not create false jaw or lip depth changes", () => {
  const b = fit(samples, { card: 60 });
  const m = calibrated(
    face({ span: 130, roll: 0.14, yaw: 0.2, chin: 0.1, forward: 0.05 }),
    b,
  );
  near(m.chin, 6);
  near(m.forward, 3);
  near(m.width, 48);
  assert.equal(m.cm, null);
});
test("no invented mm without measured scale, explicit PD overrides card", () => {
  const m = calibrated(face(), fit(samples));
  assert.equal(m.unit, "%");
  near(m.width, 80);
  near(fit(samples, { card: 68, pd: 60 }).scale, 60);
});
test("calibration rejects movement, extreme pose and invalid references", () => {
  assert.ok(issue(face({ yaw: 0.5 })));
  assert.throws(() => fit(samples, { pd: -2 }));
  assert.throws(() => fit(samples.slice(0, 15)));
  assert.throws(() => fit(samples.map((s, i) => ({ ...s, span: 90 + i }))));
  assert.equal(calibrated(face({ yaw: 0.42 }), fit(samples)), null);
  assert.equal(calibrated({ ...face(), h: 800 }, fit(samples)), null);
  assert.equal(geometry([], 640, 480), null);
});
test("calibrated noise floor affects onset only with calibration enabled", () => {
  const s = new Segmenter();
  const { thresholds } = fit(samples);
  s.push({ time: 0, gap: 0, width: 0.7, thresholds });
  s.push({ time: 40, gap: 0.03, width: 0.7, thresholds });
  assert.equal(s.active, true);
  const raw = new Segmenter();
  raw.push({ time: 0, gap: 0, width: 0.7 });
  raw.push({ time: 40, gap: 0.03, width: 0.7 });
  assert.equal(raw.active, false);
});

import {
  MovementCapture,
  personalShape,
  verifyDistance,
} from "./calibration.js";

test("guided gestures learn personal ranges only after a return to rest", () => {
  const b = fit(samples, { pd: 62 });
  const trial = new MovementCapture(b);
  let time = 0;
  const hold = (overrides, n = 18) => {
    let result;
    for (let i = 0; i < n; i++)
      result = trial.push({ ...samples[0], ...overrides }, (time += 40));
    return result;
  };
  const ah = { open: 0.36 },
    oo = { width: 0.61, open: 0.09 },
    ee = { width: 1.01, open: 0.07 };
  hold({}, 30);
  assert.equal(trial.index, 0);
  hold(ah, 6);
  trial.push(null, (time += 40));
  hold(ah, 12);
  assert.equal(trial.index, 0);
  time += 500;
  hold(ah);
  hold(oo);
  hold(ee);
  assert.equal(trial.index, 3);
  assert.equal(b.poses, undefined);
  const { profile, done } = hold({});
  assert.equal(done, true);
  assert.equal(personalShape(ah, profile), "open");
  assert.equal(personalShape(oo, profile), "rounded");
  assert.equal(personalShape(ee, profile), "spread");
  assert.equal(personalShape(samples[0], profile), "closed");
  near(profile.thresholds.gap, 0.36 * 0.12);
  near(profile.thresholds.width, (1.01 - 0.61) * 0.17);
});

test("a second ruler measurement reports depth error without changing the reference", () => {
  const base = fit(samples, { cm: 60 });
  const check = Array.from({ length: 20 }, () => face({ span: 150 }));
  check[0] = face({ span: 110 });
  const result = verifyDistance(check, base, 42);
  near(result.predicted, 40);
  near(result.difference, -2);
  near(result.error, 200 / 42);
  assert.equal(base.cm, 60);
  assert.throws(() => verifyDistance(check, base, 61));
  assert.throws(() => verifyDistance(check.slice(0, 5), base, 42));
  assert.throws(() => verifyDistance(check, fit(samples), 42));
});

test("restore only compatible calibration and use the personal movement ranges", () => {
  const base = {
    ...fit(samples, { pd: 62, cm: 55 }),
    poses: { open: 0.32, round: 0.5, spread: 1 },
  };
  const restored = restoreCalibration(
    JSON.parse(JSON.stringify({ version: 1, base })),
  );
  assert.deepEqual(restored, JSON.parse(JSON.stringify(base)));
  const [gap, width] = movement({ open: 0.16, width: 0.9 }, restored);
  near(gap, 0.5);
  near(width, 0.2);
  assert.equal(restoreCalibration({ version: 2, base }), null);
  assert.equal(
    restoreCalibration({ version: 1, base: { ...base, thresholds: null } }),
    null,
  );
  assert.equal(
    restoreCalibration({
      version: 1,
      base: { ...base, poses: { ...base.poses, open: 0 } },
    }),
    null,
  );
});

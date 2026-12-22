import test from "node:test";
import assert from "node:assert/strict";
import { HeadSigns, headPose } from "./head.js";

// `TRACES=3000 node --test head.test.js` gives steadier rates.
const TRACES = Number(process.env.TRACES ?? 200);
const RAD = Math.PI / 180;

// MediaPipe's own reference face, in centimetres: x to the camera's right,
// y up, z toward the camera. Only points the skull holds still.
const SKULL = {
  10: [0, 8.26, 4.48],
  168: [0, 3.27, 5.24],
  6: [0, 2.47, 5.79],
  197: [0, 1.73, 6.32],
  195: [0, 1.06, 6.77],
  4: [0, -0.46, 7.59],
  33: [-4.45, 2.66, 3.17],
  133: [-1.86, 2.59, 3.76],
  362: [1.86, 2.59, 3.76],
  263: [4.45, 2.66, 3.17],
  127: [-7.74, 2.36, -2.01],
  356: [7.74, 2.36, -2.01],
  234: [-7.66, 0.67, -2.44],
  454: [7.66, 0.67, -2.44],
};

// Turns the reference face and photographs it. Every other landmark, the lips
// and chin included, is NaN, so using one would show up at once.
function photograph(
  { yaw = 0, pitch = 0, roll = 0 },
  { aspect = 16 / 9, far = 55, x = 0, y = 2.4, noise = () => 0 } = {},
) {
  const turn = (a, b, angle) => [
    a * Math.cos(angle) - b * Math.sin(angle),
    a * Math.sin(angle) + b * Math.cos(angle),
  ];
  const lens = 1.4;
  const face = Array.from({ length: 478 }, () => ({ x: NaN, y: NaN, z: NaN }));
  for (const [id, [px, py, pz]] of Object.entries(SKULL)) {
    // Image directions: y down, z away from the camera.
    let [X, Y, Z] = [px, -py, -pz];
    [Z, Y] = turn(Z, Y, -pitch * RAD);
    [X, Z] = turn(X, Z, yaw * RAD);
    [X, Y] = turn(X, Y, roll * RAD);
    const size = lens / (far + Z);
    face[id] = {
      x: 0.5 + ((X + x) * size) / aspect + noise() / aspect,
      y: 0.5 + (Y + y) * size + noise(),
      z: (Z * lens) / far / aspect + (3 * noise()) / aspect,
    };
  }
  return face;
}

function random(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + (b - a) * next();
  return {
    next,
    between,
    side: () => (next() < 0.5 ? -1 : 1),
    normal: () =>
      Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
  };
}

test("each angle is measured, with its documented sign", () => {
  for (const aspect of [16 / 9, 4 / 3])
    for (const axis of ["yaw", "pitch", "roll"])
      for (const angle of [-25, -10, 0, 10, 25]) {
        const pose = headPose(
          photograph({ [axis]: angle }, { aspect }),
          aspect,
        );
        for (const name of ["yaw", "pitch", "roll"]) {
          const off = pose[name] - (name === axis ? angle : 0);
          assert.ok(
            Math.abs(off) < 2.5 + Math.abs(angle) * 0.1,
            `${axis} ${angle}: ${name} off ${off}`,
          );
        }
      }
  // The nose moves right in the camera image, down, and the right eye drops.
  assert.ok(headPose(photograph({ yaw: 10 }), 16 / 9).yaw > 0);
  const low = photograph({ pitch: 10 });
  assert.ok(low[6].y > low[127].y && headPose(low, 16 / 9).pitch > 0);
  const tilted = photograph({ roll: 10 });
  assert.ok(tilted[263].y > tilted[33].y && headPose(tilted, 16 / 9).roll > 0);
});

test("tilting or leaning does not look like turning", () => {
  for (const roll of [-30, 30]) {
    const { yaw, pitch } = headPose(photograph({ roll }), 16 / 9);
    assert.ok(Math.abs(yaw) < 3 && Math.abs(pitch) < 3);
  }
  const near = headPose(photograph({}, { far: 40 }), 16 / 9);
  const far = headPose(photograph({}, { far: 80 }), 16 / 9);
  assert.ok(Math.abs(near.yaw - far.yaw) < 1);
  assert.ok(Math.abs(near.pitch - far.pitch) < 3);
});

test("no face gives no pose", () => {
  assert.equal(headPose(undefined, 1), null);
});

const rest = () => ({ yaw: 0, pitch: 0, roll: 0 });
const add =
  (...parts) =>
  (t) =>
    parts.reduce((sum, part) => {
      const p = part(t);
      for (const axis in sum) sum[axis] += p[axis] ?? 0;
      return sum;
    }, rest());
const ease = (t, start, length) => {
  const u = Math.min(1, Math.max(0, (t - start) / length));
  return u * u * (3 - 2 * u);
};

// All motions take seconds and return degrees.
// A swinging gesture that starts and ends at rest. Real ones are uneven, so
// each half cycle has its own size and length, and other axes leak in.
function swing(r, axis, { start = 1, size, rate, cycles, side = r.side() }) {
  const halves = [];
  let from = start;
  for (let i = 0; i < Math.round(cycles * 2); i++) {
    const length = r.between(0.88, 1.12) / rate / 2;
    halves.push([from, length, size * r.between(0.85, 1.15)]);
    from += length;
  }
  // Many nods only go down and come back to level, without rising above it.
  const level = axis === "pitch" && r.next() < 0.5;
  const leaks = Object.keys(rest())
    .filter((name) => name !== axis)
    .map((name) => [name, r.between(-0.2, 0.2)]);
  return (t) => {
    const i = halves.findIndex(([at, length]) => t >= at && t < at + length);
    if (i < 0) return {};
    const [at, length, most] = halves[i];
    const u = (Math.PI * (t - at)) / length;
    const value =
      side *
      most *
      (level
        ? (1 - Math.cos(u + (i % 2) * Math.PI)) / 2
        : (i % 2 ? -1 : 1) * Math.sin(u));
    return {
      [axis]: value,
      ...Object.fromEntries(
        leaks.map(([name, share]) => [name, value * share]),
      ),
    };
  };
}

// Slow wandering, as the sum of a few waves on each axis.
function sway(r, { yaw, pitch, roll, slowest = 0.1, fastest = 1.1 }) {
  const waves = Object.entries({ yaw, pitch, roll }).flatMap(([axis, size]) =>
    [0, 1, 2].map(() => [
      axis,
      (size / 2) * r.between(0.4, 1),
      2 * Math.PI * r.between(slowest, fastest),
      r.between(0, 6.3),
    ]),
  );
  return (t) => {
    const p = rest();
    for (const [axis, size, speed, phase] of waves)
      p[axis] += size * Math.sin(speed * t + phase);
    return p;
  };
}
const still = (r) => sway(r, { yaw: 1.5, pitch: 1.5, roll: 1, fastest: 0.5 });

// Someone talking: sway, small syllable beats, nods for emphasis (some
// doubled), and turns toward something else.
function talking(r, length, lively = false) {
  const parts = [
    sway(r, {
      yaw: lively ? r.between(6, 14) : r.between(3, 9),
      pitch: r.between(2, 6),
      roll: 4,
      fastest: lively ? 1.6 : 1.1,
    }),
    sway(r, { yaw: 1, pitch: 1.5, roll: 0.7, slowest: 1.5, fastest: 4 }),
  ];
  for (let t = 0.5; t < length; t += r.between(1, 4))
    parts.push(
      swing(r, "pitch", {
        start: t,
        size: r.between(4, 12),
        rate: r.between(1, 2),
        cycles: r.next() < 0.3 ? 1 : 0.5,
        side: 1,
      }),
    );
  for (
    let t = 1;
    t < length;
    t += lively ? r.between(0.6, 3) : r.between(2, 6)
  ) {
    const by = r.side() * r.between(5, 15),
      takes = r.between(0.25, 0.5),
      hold = r.between(0, lively ? 0.5 : 2),
      start = t;
    parts.push((now) => ({
      yaw:
        by * (ease(now, start, takes) - ease(now, start + takes + hold, takes)),
    }));
  }
  return add(...parts);
}

// What the camera makes of a motion: uneven frame times, lost frames,
// jitter, and now and then one badly placed face.
function film(
  r,
  motion,
  { fps, length = 4, lost = 0.04, speaking = () => false },
) {
  const frames = [];
  const jitter = r.between(0.2, 0.7);
  for (let t = 0; t < length; t += (1 / fps) * r.between(0.85, 1.15)) {
    if (r.next() < lost) continue;
    const pose = motion(t);
    const slip = r.next() < 0.003 ? r.side() * 15 : 0;
    for (const axis in pose) pose[axis] += r.normal() * jitter + slip;
    frames.push({ time: 5000 + t * 1000, pose, speaking: speaking(t) });
  }
  return frames;
}
const read = (frames, signs = new HeadSigns()) =>
  frames.map((frame) => signs.push(frame)).filter(Boolean);

// Runs many random films and counts what was returned.
function survey(name, fps, make) {
  const count = { no: 0, yes: 0, nothing: 0, repeated: 0 };
  for (let seed = 1; seed <= TRACES; seed++) {
    const found = read(make(random(seed * 7919 + fps)));
    if (!found.length) count.nothing++;
    if (found.length > 1) count.repeated++;
    if (found.includes("no")) count.no++;
    if (found.includes("yes")) count.yes++;
  }
  const rate = (n) => `${((100 * n) / TRACES).toFixed(2)}%`;
  const line = Object.entries(count).map(([key, n]) => `${key} ${rate(n)}`);
  return {
    ...count,
    line: `${name}, ${fps} fps, ${TRACES}: ${line.join(", ")}`,
  };
}
const each = (name, make, check) => {
  for (const fps of [15, 30])
    test(`${name} at ${fps} fps`, (t) => {
      const result = survey(name, fps, (r) => make(r, fps));
      t.diagnostic(result.line);
      check(result);
    });
};
const mostly = (sign, share) => (result) => {
  const other = sign === "no" ? "yes" : "no";
  assert.ok(result[sign] >= TRACES * share, result.line);
  assert.equal(result[other], 0, result.line);
  assert.ok(result.repeated <= TRACES * 0.01, result.line);
};
const never =
  (...signs) =>
  (result) => {
    for (const sign of signs) assert.equal(result[sign], 0, result.line);
  };
// For cases where a badly placed face can complete the pattern by chance.
const rarely = (share) => (result) =>
  assert.ok(result.no <= TRACES * share, result.line);
const shake = (r) =>
  swing(r, "yaw", {
    size: r.between(10, 25),
    rate: r.between(1.6, 3.2),
    cycles: r.between(2, 4),
  });
const nod = (r) =>
  swing(r, "pitch", {
    size: r.between(6, 15),
    rate: r.between(1.6, 3),
    cycles: r.between(2, 4),
    side: 1,
  });

each(
  "a head shake is a no",
  (r, fps) => film(r, add(still(r), shake(r)), { fps }),
  mostly("no", 0.97),
);
each(
  "a head shake that sets off the lip detector is still a no",
  (r, fps) =>
    film(r, add(still(r), shake(r)), { fps, speaking: (t) => t > 1.1 }),
  mostly("no", 0.93),
);
each(
  "a head shake on top of talking is usually a no",
  (r, fps) => {
    const talk = talking(r, 4);
    // People stop their own nods and turns to shake their head.
    const quieter = (t) =>
      Object.fromEntries(Object.entries(talk(t)).map(([k, v]) => [k, v * 0.3]));
    return film(r, add(quieter, shake(r)), { fps, speaking: () => true });
  },
  mostly("no", 0.85),
);
// Most people shake gently, and the shake itself sets off the lip detector.
for (const [name, lips] of [
  ["a gentle shake", () => false],
  ["a gentle shake that sets off the lip detector", () => true],
])
  each(
    name,
    (r, fps) =>
      film(
        r,
        add(
          still(r),
          swing(r, "yaw", {
            size: r.between(6, 10),
            rate: r.between(1.4, 3.2),
            cycles: r.between(2, 4),
          }),
        ),
        { fps, speaking: lips },
      ),
    mostly("no", 0.8),
  );
each(
  "a very small shake is never a yes",
  (r, fps) =>
    film(
      r,
      add(
        still(r),
        swing(r, "yaw", { size: r.between(4, 9), rate: 2.5, cycles: 3 }),
      ),
      { fps },
    ),
  never("yes"),
);
each(
  "a nod is a yes",
  (r, fps) => film(r, add(still(r), nod(r)), { fps }),
  mostly("yes", 0.95),
);

for (const [name, lips] of [
  ["talking", () => true],
  ["talking that the lip detector misses", () => false],
])
  each(
    name,
    (r, fps) => film(r, talking(r, 20), { fps, length: 20, speaking: lips }),
    never("no"),
  );

// Wide, fast, constant swaying: close to a shake by any measure.
for (const [name, lips, most] of [
  ["very lively talking", () => true, 0.12],
  ["very lively talking that the lip detector misses", () => false, 0.16],
])
  each(
    name,
    (r, fps) =>
      film(r, talking(r, 20, true), { fps, length: 20, speaking: lips }),
    rarely(most),
  );

each(
  "one glance aside and back",
  (r, fps) => {
    const by = r.side() * r.between(10, 40),
      out = r.between(0.15, 0.5),
      hold = r.between(0, 1),
      back = r.between(0.15, 0.5),
      past = r.between(0, 0.12);
    return film(
      r,
      add(still(r), (t) => ({
        yaw:
          by *
          (ease(t, 1, out) -
            (1 + past) * ease(t, 1 + out + hold, back) +
            past * ease(t, 1 + out + hold + back, 0.2)),
      })),
      { fps },
    );
  },
  rarely(0.001),
);
each(
  "looking to one side, then the other, and back",
  (r, fps) =>
    film(
      r,
      add(
        still(r),
        swing(r, "yaw", {
          size: r.between(10, 35),
          rate: r.between(0.5, 2),
          cycles: 1,
        }),
      ),
      { fps },
    ),
  rarely(0.015),
);
each(
  "turning away slowly",
  (r, fps) => {
    const by = r.side() * r.between(20, 60),
      takes = r.between(1, 3);
    return film(
      r,
      add(still(r), (t) => ({ yaw: by * ease(t, 0.5, takes) })),
      { fps },
    );
  },
  never("no", "yes"),
);
each(
  "tilting from side to side",
  (r, fps) =>
    film(
      r,
      add(
        still(r),
        swing(r, "roll", {
          size: r.between(8, 20),
          rate: r.between(1, 3),
          cycles: 3,
        }),
      ),
      { fps },
    ),
  never("no", "yes"),
);
each(
  "sitting still with a jittery picture",
  (r, fps) => film(r, still(r), { fps, length: 20 }),
  never("no", "yes"),
);
each(
  "leaning in and out, measured from landmarks",
  (r, fps) => {
    const rate = r.between(0.2, 1),
      x = r.between(-12, 12),
      y = r.between(-6, 6);
    const frames = film(r, still(r), { fps, length: 8 });
    return frames.map((frame) => {
      const far = 55 + 12 * Math.sin(2 * Math.PI * rate * (frame.time / 1000));
      const noise = () => r.normal() * 0.0006;
      const face = photograph(frame.pose, { far, x, y, noise });
      return { ...frame, pose: headPose(face, 16 / 9) };
    });
  },
  never("no", "yes"),
);

// A steady shake: from rest, 15 degrees each way, twice a second.
const plain = (from, to, fps = 30, start = 1000) =>
  Array.from({ length: Math.round((to - from) * fps) }, (_, i) => {
    const t = from + i / fps;
    const on = t >= 1 && t < 3 ? 15 * Math.sin(4 * Math.PI * (t - 1)) : 0;
    return {
      time: start + t * 1000,
      pose: { yaw: on, pitch: 0, roll: 0 },
      speaking: false,
    };
  });

test("a long shake is reported once, and again only after stillness", () => {
  const signs = new HeadSigns();
  assert.deepEqual(read(plain(0, 4), signs), ["no"]);
  assert.deepEqual(read(plain(0, 4, 30, 5000), signs), ["no"]);
  assert.deepEqual(read(plain(1, 3, 30, 9000), new HeadSigns()), ["no"]);
});

test("a shake is reported before it has finished", () => {
  const signs = new HeadSigns();
  const frame = plain(0, 4).find((f) => signs.push(f));
  assert.ok(frame.time - 2000 < 1000);
});

test("a gap in time breaks a gesture instead of joining its halves", () => {
  const frames = plain(0, 1.5).concat(plain(1.5, 1.8, 30, 1400));
  assert.deepEqual(read(frames), []);
  const early = plain(0, 1.5).concat(plain(1.5, 1.8, 30, -5000));
  assert.deepEqual(read(early), []);
});

test("a gap during a shake does not report it twice", () => {
  const frames = plain(0, 2).concat(plain(2, 4, 30, 1500));
  assert.deepEqual(read(frames), ["no"]);
});

test("frames without a face are skipped", () => {
  const frames = plain(0, 4).map((f, i) => (i % 9 ? f : { ...f, pose: null }));
  assert.deepEqual(read(frames), ["no"]);
  const lost = plain(0, 4).map((f) => ({ ...f, pose: null }));
  assert.deepEqual(read(lost), []);
});

test("reset forgets a half finished shake", () => {
  const signs = new HeadSigns();
  assert.deepEqual(read(plain(0, 1.5), signs), []);
  signs.reset();
  assert.deepEqual(read(plain(1.5, 1.8), signs), []);
});

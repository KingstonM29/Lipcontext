import test from "node:test";
import assert from "node:assert/strict";
import { covered, HandCapture, pinchLimits, restoreHand } from "./hand-calibration.js";
import { PalmSign, PINCH, Pointer, reachOf, ThumbSigns } from "./hand.js";

const WIDE = 4 / 3; // the 960x720 picture live.js asks for

function seeded(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + (b - a) * next();
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { between, normal };
}

// A right hand in centimetres: palm to the camera, fingers up, thumb at +x,
// y down, z away from the camera. Joint angles are degrees of bend.
const FINGERS = [
  { base: [2.4, -9.2, 0], bones: [4.4, 2.5, 2.2], spread: 5 },
  { base: [0.2, -9.5, 0], bones: [4.9, 2.9, 2.3], spread: 0 },
  { base: [-1.8, -8.8, 0], bones: [4.5, 2.7, 2.3], spread: -5 },
  { base: [-3.6, -7.8, 0], bones: [3.5, 2, 2], spread: -12 },
];
const STRAIGHT = [6, 6, 4],
  CURLED = [80, 100, 55],
  LOOSE = [45, 70, 35],
  BENT = [42, 48, 25],
  ROUND = [50, 62, 38];
const ACROSS = (hand) => add(mix(hand[6], hand[7], 0.7), [0, 0, -1.4]);
const RESTING = () => [5, -9, -2.5];
const OUT = () => [10, -5.5, -0.5];
const POSES = {
  point: { fingers: [STRAIGHT, CURLED, CURLED, CURLED], thumb: RESTING },
  palm: { fingers: [STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT], thumb: OUT },
  fist: { fingers: [CURLED, CURLED, CURLED, CURLED], thumb: ACROSS },
  thumb: { fingers: [CURLED, CURLED, CURLED, CURLED], thumb: OUT },
  // Knuckles under the chin, thumb lying beside the bent index finger.
  chin: {
    fingers: [LOOSE, LOOSE, LOOSE, LOOSE],
    thumb: (hand) => add(hand[6], [2, 1, 0]),
  },
  // A tight fist under the chin, thumb stretched up along the jaw.
  jaw: { fingers: [CURLED, CURLED, CURLED, CURLED], thumb: () => [4, -14, -1] },
};

const add = (a, b) => a.map((v, i) => v + b[i]);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const length = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

// Blend two poses; at 1 the thumb tip is `apart` cm from the index tip.
const pinch = (
  amount,
  { from = POSES.palm, apart = 1.6, bent = BENT } = {},
) => ({
  fingers: from.fingers.map((bend, i) => (i ? bend : mix(bend, bent, amount))),
  thumb: (hand) =>
    mix(from.thumb(hand), add(hand[8], [0.4 * apart, 0.92 * apart, 0]), amount),
});

// Bend a chain of fixed bones until its end reaches the target.
function reach(root, bones, start, target) {
  const chain = [root];
  for (const bone of bones)
    chain.push(
      add(
        chain.at(-1),
        start.map((v) => v * bone),
      ),
    );
  const pull = (from, to, bone) => mix(from, to, bone / length(from, to));
  for (let turn = 0; turn < 30; turn++) {
    chain[bones.length] = target;
    for (let i = bones.length - 1; i > 0; i--)
      chain[i] = pull(chain[i + 1], chain[i], bones[i]);
    for (let i = 0; i < bones.length; i++)
      chain[i + 1] = pull(chain[i], chain[i + 1], bones[i]);
  }
  return chain;
}

function skeleton({ fingers, thumb }) {
  const hand = [[0, 0, 0]];
  FINGERS.forEach(({ base, bones, spread }, i) => {
    let at = base,
      bend = 0;
    hand[5 + i * 4] = at;
    bones.forEach((bone, j) => {
      bend += (fingers[i][j] * Math.PI) / 180;
      const side = (spread * Math.PI) / 180;
      at = add(at, [
        bone * Math.cos(bend) * Math.sin(side),
        -bone * Math.cos(bend) * Math.cos(side),
        -bone * Math.sin(bend),
      ]);
      hand[6 + i * 4 + j] = at;
    });
  });
  reach([2.2, -2, -0.8], [4, 3.2, 2.7], [0.6, -0.8, 0], thumb(hand)).forEach(
    (p, i) => (hand[1 + i] = p),
  );
  return hand;
}

// The camera's view. `size` is wrist to middle knuckle as a share of the
// picture's height, `anchor` is the landmark placed at x, y, and the angles
// are degrees: roll in the picture, turn about the fingers, lean at the camera.
function view(pose, options = {}) {
  const { x = 0.5, y = 0.4, anchor = 8, size = 0.25, aspect = WIDE } = options;
  const { roll = 0, turn = 0, lean = 0, left = false } = options;
  const { noise = 0, random } = options;
  const spin = (p, degrees, a, b) => {
    const angle = (degrees * Math.PI) / 180,
      out = [...p];
    out[a] = p[a] * Math.cos(angle) - p[b] * Math.sin(angle);
    out[b] = p[a] * Math.sin(angle) + p[b] * Math.cos(angle);
    return out;
  };
  const points = skeleton(pose).map((p) => {
    p = spin(spin(spin(p, turn, 0, 2), lean, 1, 2), roll, 0, 1);
    return [left ? -p[0] : p[0], p[1], p[2]].map((v) => (v * size) / 9.5);
  });
  const at = points[anchor],
    wrist = points[0];
  const shake = (share) => (noise ? random.normal() * noise * share * size : 0);
  return points.map((p) => ({
    x: x + (p[0] - at[0] + shake(1)) / aspect,
    y: y + p[1] - at[1] + shake(1),
    z: (p[2] - wrist[2] + shake(2.5)) / aspect,
  }));
}

// Plays `scene(ms)`, a pose with options or null, with uneven frame times.
function play(tracker, scene, { ms, fps = 30, jitter = 0, random, start = 0 }) {
  const seen = [];
  for (let t = 0; t <= ms; ) {
    const now = scene(t);
    const hand = now && view(now.pose, { aspect: WIDE, ...now });
    const out = tracker.push({ time: start + t, hand, aspect: WIDE });
    seen.push({ t, out });
    t += (1000 / fps) * (jitter ? random.between(1 - jitter, 1 + jitter) : 1);
  }
  return seen;
}
const clicks = (seen) => seen.filter(({ out }) => out.clicked).length;
const signs = (seen) => seen.map(({ out }) => out).filter(Boolean);
const spreadOf = (values) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const squares = values.reduce((a, b) => a + (b - mean) ** 2, 0);
  return Math.sqrt(squares / values.length);
};
const percent = (v) => `${(100 * v).toFixed(2)}% of the screen`;
const ease = (t) => {
  t = Math.min(1, Math.max(0, t));
  return t * t * t * (10 - 15 * t + 6 * t * t);
};
const look = (pose, options) =>
  new Pointer().push({ time: 0, hand: view(pose, options), aspect: WIDE });

// Every kind of person: hand, distance, tilt, frame rate and tracking noise.
function* people(count, tilt = 20) {
  for (let seed = 1; seed <= count; seed++) {
    const random = seeded(seed);
    yield {
      seed,
      random,
      clock: { fps: random.between(10, 30), jitter: 0.35, random },
      body: {
        random,
        noise: 0.012,
        left: seed % 2 === 0,
        size: random.between(0.14, 0.34),
        roll: random.between(-tilt, tilt),
        turn: random.between(-25, 25),
        lean: random.between(-20, 20),
      },
    };
  }
}

test("the cursor is mirrored and follows the fingertip", () => {
  const middle = look(POSES.point, { x: 0.5, y: 0.36 });
  assert.equal(middle.visible, true);
  assert.ok(Math.abs(middle.x - 0.5) < 0.01 && Math.abs(middle.y - 0.5) < 0.01);
  const side = look(POSES.point, { x: 0.4, y: 0.3 });
  assert.ok(side.x > middle.x && side.y < middle.y);
});

test("every corner is reached with the pointing finger in the picture", () => {
  for (const aspect of [4 / 3, 16 / 9])
    for (const left of [false, true])
      for (const roll of [-20, 0, 20])
        for (const right of [-1, 1])
          for (const below of [-1, 1]) {
            const at = { x: 0.5, y: 0.36 };
            const hand = () => view(POSES.point, { ...at, left, roll, aspect });
            const out = () =>
              new Pointer().push({ time: 0, hand: hand(), aspect });
            while (Math.abs(out().x - 0.5) < 0.5) at.x += 0.005 * right;
            while (Math.abs(out().y - 0.5) < 0.5) at.y += 0.005 * below;
            // Leaning may cut off the little finger, never the pointing one.
            for (const p of roll ? hand().slice(4, 9) : hand().slice(4))
              assert.ok(p.x > 0.02 && p.x < 0.98 && p.y > 0.02 && p.y < 0.98);
          }
});

test("only a straight index finger or a pinch shows the cursor", () => {
  for (const { body } of people(200)) {
    assert.equal(look(POSES.point, body).visible, true);
    assert.equal(look(POSES.palm, body).visible, true);
    const pinched = play(new Pointer(), () => ({ ...body, pose: pinch(1) }), {
      ms: 200,
    });
    assert.equal(pinched.at(-1).out.visible, true);
    for (const pose of [POSES.fist, POSES.thumb, POSES.chin, POSES.jaw])
      assert.equal(look(pose, body).visible, false);
  }
  const none = new Pointer().push({ time: 0, hand: null, aspect: WIDE });
  assert.equal(none.visible, false);
  assert.ok(Number.isFinite(none.x) && Number.isFinite(none.y));
});

test("a finger pointed at the camera still counts, and does not click", () => {
  for (const { body, clock } of people(100)) {
    const seen = play(
      new Pointer(),
      (t) => ({ ...body, pose: POSES.point, lean: 55 * ease(t / 600) }),
      { ...clock, ms: 1500 },
    );
    assert.equal(seen.at(-1).out.visible, true);
    assert.equal(clicks(seen), 0);
  }
});

test("a still finger keeps the cursor still, a moving one leads it", (t) => {
  for (const fps of [10, 15, 30]) {
    const random = seeded(7);
    const rest = play(
      new Pointer(),
      () => ({ pose: POSES.point, noise: 0.012, random }),
      { ms: 20000, fps },
    ).slice(fps);
    // The same noise without smoothing: a new Pointer for every frame.
    const raw = rest.map(() => look(POSES.point, { noise: 0.012, random }));
    const calm = spreadOf(rest.map(({ out }) => out.y)),
      rough = spreadOf(raw.map(({ y }) => y));
    const path = (ms) => 0.5 + 0.2 * Math.cos((2 * Math.PI * ms) / 2000);
    const sweep = play(
      new Pointer(),
      (ms) => ({ pose: POSES.point, x: path(ms) }),
      { ms: 8000, fps },
    ).filter(({ t }) => t > 2000);
    const unit = (look(POSES.point, { x: 0.4 }).x - 0.5) / 0.1;
    const error = (lag) =>
      sweep.reduce(
        (sum, { t, out }) =>
          sum + (out.x - 0.5 + (path(t - lag) - 0.5) * unit) ** 2,
        0,
      );
    let lag = 0;
    for (let ms = 0; ms < 300; ms++) if (error(ms) < error(lag)) lag = ms;
    t.diagnostic(
      `${fps} fps: jitter ${percent(rough)} -> ${percent(calm)}, lag ${lag} ms`,
    );
    assert.ok(calm < rough * 0.6, `jitter ${calm} of ${rough}`);
    assert.ok(lag < 60, `lag ${lag} ms`);
  }
});

test("each pinch clicks once, on the target", (t) => {
  const drifts = [];
  let bare = 0;
  for (const { body, clock, random, seed } of people(300)) {
    const style = {
      from: seed % 3 ? POSES.palm : POSES.point,
      bent: seed % 4 < 2 ? BENT : ROUND,
    };
    const close = random.between(150, 700);
    // The knuckles stay still, so the closing finger pulls its own tip away.
    const scene = (ms) => {
      const amount = ease((ms - 800) / close) - ease((ms - 1500 - close) / 250);
      return { ...body, pose: pinch(amount, style), anchor: 5, y: 0.6 };
    };
    const seen = play(new Pointer(), scene, { ...clock, ms: 3000 });
    assert.equal(clicks(seen), 1, `person ${seed}`);
    const aimed = seen.filter(({ t }) => t > 400 && t < 800);
    const mean = (k) =>
      aimed.reduce((a, { out }) => a + out[k], 0) / aimed.length;
    const away = ({ out }) => Math.hypot(out.x - mean("x"), out.y - mean("y"));
    const click = seen.find(({ out }) => out.clicked);
    drifts.push(away(click));
    const tip = (amount) =>
      look(pinch(amount, style), { ...body, noise: 0, anchor: 5, y: 0.6 });
    bare += Math.hypot(tip(1).x - tip(0).x, tip(1).y - tip(0).y) / 300;
    assert.ok(seen.every(({ out }) => out.visible), `person ${seed} blinked`);
    assert.equal(seen.at(-1).out.pinching, false);
  }
  drifts.sort((a, b) => a - b);
  t.diagnostic(
    `drift at the click: median ${percent(drifts[150])}, ` +
      `95th ${percent(drifts[285])}, worst ${percent(drifts[299])}; ` +
      `the fingertip itself ${percent(bare)}`,
  );
  assert.ok(drifts[285] < 0.04);
});

test("a pinch right after a quick move lands where the move ended", () => {
  const scene = (ms) => ({
    pose: pinch(ease((ms - 800) / 250)),
    anchor: 5,
    x: 0.65 - 0.3 * ease((ms - 300) / 400),
    y: 0.6,
  });
  const seen = play(new Pointer(), scene, { ms: 1300 });
  const target = look(POSES.palm, { ...scene(790), pose: POSES.palm });
  const { out } = seen.find(({ out }) => out.clicked);
  assert.ok(Math.hypot(out.x - target.x, out.y - target.y) < 0.03);
});

test("a held pinch does not click again and keeps the cursor still", () => {
  for (const { body, clock } of people(100)) {
    const seen = play(
      new Pointer(),
      (ms) => ({ ...body, pose: pinch(ease((ms - 500) / 250)) }),
      { ...clock, ms: 5000 },
    );
    assert.equal(clicks(seen), 1);
    const held = seen.filter(({ t }) => t > 1200);
    assert.ok(held.every(({ out }) => out.pinching));
    assert.ok(held.every(({ out }) => out.x === held[0].out.x));
  }
});

test("a hand that arrives pinched must open before it can click", () => {
  for (const { body, clock } of people(100)) {
    const scene = (ms) => {
      if (ms < 300) return null;
      const amount = 1 - ease((ms - 1500) / 200) + ease((ms - 2500) / 200);
      return { ...body, pose: pinch(amount) };
    };
    const seen = play(new Pointer(), scene, { ...clock, ms: 3200 });
    assert.equal(clicks(seen.filter(({ t }) => t < 2500)), 0);
    assert.equal(clicks(seen), 1);
  }
});

test("losing the hand for a moment neither clicks nor jumps", () => {
  for (const { body, clock } of people(200))
    for (const amount of [0, 1]) {
      const pose = (ms) => pinch(amount * ease((ms - 400) / 200));
      const seen = play(
        new Pointer(),
        (ms) => (ms > 1500 && ms < 1600 ? null : { ...body, pose: pose(ms) }),
        { ...clock, ms: 2500 },
      );
      assert.equal(clicks(seen), amount);
      const after = seen.filter(({ t }) => t > 1200);
      for (const [i, { out }] of after.entries()) {
        assert.equal(out.visible, true);
        const last = after[Math.max(0, i - 1)].out;
        assert.ok(Math.hypot(out.x - last.x, out.y - last.y) < 0.03);
      }
    }
});

test("a hand that is gone hides the cursor and starts afresh elsewhere", () => {
  const seen = play(
    new Pointer(),
    (ms) => {
      if (ms > 500 && ms < 1500) return null;
      return { pose: POSES.point, x: ms < 1000 ? 0.7 : 0.3 };
    },
    { ms: 2000 },
  );
  assert.equal(seen.find(({ t }) => t > 1000).out.visible, false);
  const back = seen.find(({ t }) => t >= 1500).out;
  assert.equal(back.visible, true);
  assert.ok(Math.abs(back.x - look(POSES.point, { x: 0.3 }).x) < 0.001);
});

test("pointing around, making a fist and thumb signs never click", () => {
  const between = (a, b, t) => ({
    fingers: a.fingers.map((bend, i) => mix(bend, b.fingers[i], t)),
    thumb: (hand) => mix(a.thumb(hand), b.thumb(hand), t),
  });
  for (const { body, clock, random, seed } of people(300)) {
    const time = random.between(150, 400);
    const a = seed % 2 ? POSES.point : POSES.palm;
    const b = [POSES.fist, POSES.thumb, POSES.chin, POSES.jaw][seed % 4];
    const scene = (ms) => ({
      ...body,
      pose: between(a, b, ease((ms - 600) / time) - ease((ms - 1500) / time)),
      x: 0.5 + 0.2 * Math.sin(ms / 300),
    });
    const seen = play(new Pointer(), scene, { ...clock, ms: 2600 });
    assert.equal(clicks(seen), 0, `person ${seed}`);
  }
});

test("reset forgets the pinch and the place", () => {
  const pointer = new Pointer();
  play(pointer, () => ({ pose: POSES.point }), { ms: 300 });
  pointer.reset();
  const hand = view(pinch(1));
  const out = pointer.push({ time: 400, hand, aspect: WIDE });
  assert.equal(out.clicked, false);
});

test("a pinched hand after a pause in tracking does not click", () => {
  const pointer = new Pointer();
  play(pointer, () => ({ pose: POSES.palm }), { ms: 300 });
  const seen = play(pointer, () => ({ pose: pinch(1) }), {
    ms: 500,
    start: 3000,
  });
  assert.equal(clicks(seen), 0);
});

test("a quick tap clicks once", () => {
  for (const { body, clock } of people(100)) {
    const seen = play(
      new Pointer(),
      (ms) => ({
        ...body,
        pose: pinch(ease((ms - 600) / 200) - ease((ms - 950) / 200)),
      }),
      { ...clock, ms: 1800 },
    );
    assert.equal(clicks(seen), 1);
  }
});

// Thumb up: the hand rolled until the thumb is on top, in either hand.
const up = (body) => ({
  ...body,
  pose: POSES.thumb,
  roll: body.roll - 85,
  anchor: 9,
});
const down = (body) => ({ ...up(body), roll: body.roll + 95 });

test("a held thumb says yes or no once, after about half a second", () => {
  for (const { body, clock, seed } of people(300, 15))
    for (const [pose, sign] of [[up, "yes"], [down, "no"]]) {
      const seen = play(
        new ThumbSigns(),
        (ms) => (ms < 300 ? null : pose(body)),
        { ...clock, ms: 3000 },
      );
      assert.deepEqual(signs(seen), [sign], `person ${seed}`);
      const { t } = seen.find(({ out }) => out);
      assert.ok(t >= 780 && t <= 1200, `fired at ${t}`);
    }
});

test("a thumb must be let go before it counts again", () => {
  const body = { roll: 0 };
  const scene = (ms) => {
    if (ms < 1000) return up(body);
    if (ms < 1100) return null; // one lost moment is not letting go
    if (ms < 2200) return up(body);
    if (ms < 2700) return { pose: POSES.palm };
    return up(body);
  };
  for (const fps of [10, 20, 30]) {
    const seen = play(new ThumbSigns(), scene, { ms: 4000, fps });
    assert.deepEqual(signs(seen), ["yes", "yes"]);
    assert.ok(seen.findLast(({ out }) => out).t >= 3200);
  }
});

test("a stalled camera is not a held thumb, nor a released one", () => {
  const thumbs = new ThumbSigns();
  const hand = view(POSES.thumb, up({ roll: 0 }));
  const push = (time) => thumbs.push({ time, hand, aspect: WIDE });
  assert.equal(push(0), null);
  assert.equal(push(900), null);
  const fired = [1000, 1100, 1200, 1300, 1400].map(push).filter(Boolean);
  assert.deepEqual(fired, ["yes"]);
  const later = [2400, 2500, 2700, 2900, 3100].map(push).filter(Boolean);
  assert.deepEqual(later, []);
});

test("a brief thumb and other poses say nothing", () => {
  const brief = play(
    new ThumbSigns(),
    (ms) => (ms < 350 ? up({ roll: 0 }) : { pose: POSES.palm }),
    { ms: 1500 },
  );
  assert.deepEqual(signs(brief), []);
  for (const { body, clock, random, seed } of people(300)) {
    const roll = random.between(-60, 60); // any lean a forearm can have
    for (const pose of [
      POSES.point,
      POSES.palm,
      POSES.fist,
      POSES.chin,
      POSES.jaw,
      pinch(1),
      pinch(1, { from: POSES.point }),
    ]) {
      const seen = play(new ThumbSigns(), () => ({ ...body, roll, pose }), {
        ...clock,
        ms: 1500,
      });
      assert.deepEqual(signs(seen), [], `person ${seed} ${pose}`);
    }
  }
});

test("a sideways thumb says nothing", () => {
  for (const { body, clock } of people(200, 10))
    for (const tilt of [-55, 55, 90, -90]) {
      const roll = up(body).roll + tilt;
      const scene = () => ({ ...up(body), roll, turn: 0, lean: 0 });
      const seen = play(new ThumbSigns(), scene, { ...clock, ms: 1500 });
      assert.deepEqual(signs(seen), []);
    }
});

test("the cursor sits on the fingertip in whatever part of the picture is shown", () => {
  for (const area of [
    { left: 0, top: 0, width: 1, height: 1 },
    { left: 0.3, top: 0.1, width: 0.5, height: 0.6 },
  ]) {
    const hand = view(POSES.point, { x: 0.45, y: 0.36 });
    const at = new Pointer().push({ time: 0, hand, aspect: WIDE, area });
    assert.ok(Math.abs(area.left + at.x * area.width - 0.55) < 1e-9);
    assert.ok(Math.abs(area.top + at.y * area.height - 0.36) < 1e-9);
  }
});

// Open hand, then a finger going round, then pinches, as the prompts ask.
const lesson = (body, { wide = 0.22, tall = 0.18, apart = 1.6 } = {}) => (t) => {
  if (t < 2000) return { ...body, pose: POSES.palm };
  const turn = ((t - 2000) / 2500) * 2 * Math.PI;
  if (t < 7500)
    return {
      ...body,
      pose: POSES.point,
      x: 0.5 + wide * Math.cos(turn),
      y: 0.36 + tall * Math.sin(turn),
    };
  const amount = ease(1.6 * Math.sin(((t - 7500) / 1200) * 2 * Math.PI));
  return { ...body, pose: pinch(amount, { apart }) };
};
const learn = (scene, options) => {
  const capture = new HandCapture();
  const seen = play(capture, scene, options);
  return seen.find(({ out }) => out.profile)?.out.profile;
};

test("calibration learns the reach and a pinch the pointer then follows", (t) => {
  let learned = 0,
    hits = 0,
    before = 0;
  for (const { body, clock } of people(100)) {
    const own = { ...body, x: 0.5, y: 0.4 };
    const profile = learn(lesson(own), { ...clock, ms: 14000 });
    if (!profile) {
      const capture = new HandCapture();
      const end = play(capture, lesson(own), { ...clock, ms: 14000 }).at(-1).out;
      t.diagnostic(`size ${body.size.toFixed(2)} ${clock.fps.toFixed(0)} fps: ${end.label}`);
      continue;
    }
    learned++;
    assert.deepEqual(restoreHand(JSON.parse(JSON.stringify(profile))), profile);
    const { area } = profile;
    assert.ok(area.left < 0.32 && area.left + area.width > 0.68);
    assert.ok(area.top < 0.25 && area.top + area.height > 0.47);
    const tap = (at) => ({ ...own, pose: pinch(ease((at - 700) / 200) - ease((at - 1300) / 200)) });
    const count = (pointer) => clicks(play(pointer, tap, { ...clock, ms: 2000 }));
    const pointer = new Pointer();
    before += count(new Pointer()) === 1;
    pointer.tune(profile.pinch);
    hits += count(pointer) === 1;
  }
  t.diagnostic(`${learned} of 100 learned, ${hits} pinches heard, ${before} with the usual limits`);
  assert.ok(learned >= 97);
  assert.ok(hits >= learned - 2);
});

test("someone whose fingertips stay further apart can click after calibrating", () => {
  const body = { x: 0.5, y: 0.4 };
  const loose = { apart: 3.1 };
  const tap = (at) => ({ ...body, pose: pinch(ease((at - 700) / 200) - ease((at - 1300) / 200), loose) });
  assert.equal(clicks(play(new Pointer(), tap, { ms: 2000 })), 0);
  const profile = learn(lesson(body, loose), { ms: 14000 });
  const pointer = new Pointer();
  pointer.tune(profile.pinch);
  assert.equal(clicks(play(pointer, tap, { ms: 2000 })), 1);
});

test("calibration waits for the right hand shape and never ends without it", () => {
  for (const pose of [null, POSES.fist, POSES.point]) {
    const capture = new HandCapture();
    const seen = play(capture, () => pose && { pose }, { ms: 20000 });
    assert.equal(seen.at(-1).out.step, 0);
    assert.equal(seen.at(-1).out.profile, undefined);
  }
});

test("a short reach still gives an area the menu fits in", () => {
  const profile = learn(lesson({ x: 0.5, y: 0.4 }, { wide: 0.05, tall: 0.03 }), { ms: 30000 });
  // The scene moves on after a while, so only the area is checked.
  const { area } = profile ?? covered([{ x: 0.5, y: 0.4 }], WIDE);
  assert.ok(area.width * WIDE >= 0.549 && area.height >= 0.359);
});

test("the covered area stays inside the picture", () => {
  const points = [0, 0, 0, 0, 0, 0].map(() => ({ x: 0.99, y: 0.99 }));
  const { area, enough } = covered(points, WIDE);
  assert.equal(enough, false);
  assert.ok(area.left >= 0 && area.left + area.width <= 1 + 1e-9);
  assert.ok(area.top >= 0 && area.top + area.height <= 0.8 + 1e-9);
});

test("a usual pinch gives the usual limits, and bad saved ones are refused", () => {
  const usual = pinchLimits(0.17, 0.8);
  for (const key of ["close", "open", "bent"])
    assert.ok(Math.abs(usual[key] - PINCH[key]) < 1e-9);
  const good = { area: reachOf(WIDE), pinch: usual };
  assert.deepEqual(restoreHand(good), good);
  for (const bad of [
    null,
    {},
    { area: good.area },
    { ...good, pinch: { ...usual, open: usual.close } },
    { ...good, pinch: { ...usual, close: "0.3" } },
    { ...good, area: { ...good.area, left: 0.9 } },
  ])
    assert.equal(restoreHand(bad), null);
});

test("an open palm held up counts once, other hands never do", () => {
  for (const { body, clock } of people(100)) {
    const held = (pose, ms = 3000) =>
      signs(play(new PalmSign(), () => ({ ...body, pose }), { ...clock, ms })).length;
    assert.equal(held(POSES.palm), 1);
    assert.equal(held(POSES.palm, 600), 0);
    for (const pose of [POSES.point, POSES.fist, POSES.thumb, POSES.chin, POSES.jaw])
      assert.equal(held(pose), 0);
  }
  const again = new PalmSign();
  const wave = (t) => (t > 1500 && t < 2200 ? null : { pose: POSES.palm });
  assert.equal(signs(play(again, wave, { ms: 4000 })).length, 2);
});

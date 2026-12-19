// MediaPipe uses image width for x and relative z, and image height for y.
// Everything below uses one unit per eye-center span until a reference is supplied.
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const norm = (a) => Math.hypot(...a);
const unit = (a) => a.map((v) => v / norm(a));
const cross = ([x, y, z], [u, v, w]) => [
  y * w - z * v,
  z * u - x * w,
  x * v - y * u,
];
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return (sorted[Math.floor(n / 2)] + sorted[Math.floor((n - 1) / 2)]) / 2;
};

export function geometry(face, w, h) {
  if (!face || face.length < 478 || !(w > 0 && h > 0)) return null;
  const p = (i) => [face[i].x * w, face[i].y * h, face[i].z * w];
  const left = mid(p(33), p(133)),
    right = mid(p(362), p(263));
  const origin = mid(left, right),
    across = sub(right, left);
  const span = norm(across);
  if (!(span >= 35)) return null;
  const x = unit(across);
  // The forehead and the two eye centers form a head-fixed reference frame.
  const z = unit(cross(x, sub(origin, p(10))));
  const y = cross(z, x);
  const distance = (i, j) => norm(sub(p(i), p(j))) / span;
  const lips = mid(p(13), p(14));
  const pupils = sub(p(473), p(468));
  const result = {
    w,
    h,
    span,
    pupilRatio: Math.hypot(pupils[0], pupils[1]) / span,
    open: distance(13, 14),
    width: distance(61, 291),
    lipHeight: distance(0, 17),
    philtrum: distance(2, 0),
    chin: dot(sub(p(152), origin), y) / span,
    forward: -dot(sub(lips, origin), z) / span,
    yaw: (Math.asin(x[2]) * 180) / Math.PI,
    pitch: (Math.atan2(y[2], z[2]) * 180) / Math.PI,
    roll: (Math.atan2(x[1], x[0]) * 180) / Math.PI,
  };
  if (!Object.values(result).every(Number.isFinite)) return null;
  return result;
}

export function issue(g) {
  if (!g) return "Move closer and keep your face in view.";
  if (Math.abs(g.yaw) > 15 || Math.abs(g.roll) > 15 || Math.abs(g.pitch) > 30)
    return "Face the camera with your head level.";
  if (g.pupilRatio < 0.75 || g.pupilRatio > 1.22)
    return "Look straight at the camera.";
  if (g.open > 0.065) return "Relax your lips and close your mouth.";
  return "";
}

export function fit(samples, { pd = null, cm = null, card = null } = {}) {
  if (pd != null && !(Number.isFinite(pd) && pd >= 30 && pd <= 90))
    throw Error("Check pupil spacing in mm.");
  if (cm != null && !(Number.isFinite(cm) && cm >= 15 && cm <= 250))
    throw Error("Check camera distance in cm.");
  if (
    samples.length < 30 ||
    samples.some(
      (s) => issue(s) || s.w !== samples[0].w || s.h !== samples[0].h,
    )
  )
    throw Error("Capture 30 stable frames at one resolution.");
  const center = (key) => median(samples.map((s) => s[key]));
  const noise = (key) => {
    const m = center(key);
    return 1.4826 * median(samples.map((s) => Math.abs(s[key] - m)));
  };
  const span = center("span");
  if (
    noise("span") > 0.025 * span ||
    noise("width") > 0.025 ||
    noise("open") > 0.012 ||
    noise("pupilRatio") > 0.035
  )
    throw Error("Too much movement. Hold still and retry.");
  // One reference plane. Effective focal length in px can only be inferred
  // when both the real distance and real pupil spacing are known.
  const scale = pd == null ? card : pd / center("pupilRatio");
  return {
    w: center("w"),
    h: center("h"),
    span,
    scale,
    cm,
    source: pd ? "Pupil spacing" : card ? "Card" : "Relative",
    focalPx: cm && scale ? (cm * 10 * span) / scale : null,
    chin: center("chin"),
    forward: center("forward"),
    width: center("width"),
    pitch: center("pitch"),
    open: center("open"),
    noise: { gap: noise("open"), width: noise("width") },
    thresholds: {
      gap: Math.min(0.055, Math.max(0.025, 6 * noise("open"))),
      width: Math.min(0.09, Math.max(0.045, 6 * noise("width"))),
    },
  };
}

export function calibrated(g, base) {
  if (
    !g ||
    !base ||
    g.w !== base.w ||
    g.h !== base.h ||
    Math.abs(g.yaw) > 15 ||
    Math.abs(g.pitch - base.pitch) > 15 ||
    Math.abs(g.roll) > 25
  )
    return null;
  const factor = base.scale ?? 100;
  return {
    open: g.open * factor,
    width: g.width * factor,
    lipHeight: g.lipHeight * factor,
    philtrum: g.philtrum * factor,
    chin: (g.chin - base.chin) * factor,
    forward: (g.forward - base.forward) * factor,
    cm: base.cm ? (base.cm * base.span) / g.span : null,
    unit: base.scale ? "mm" : "%",
  };
}

const poses = [
  {
    key: "open",
    label: "Open your mouth as in “ah”",
    matches: (g, b) => g.open - b.open > 0.1,
  },
  {
    key: "round",
    label: "Round your lips as in “oo”",
    matches: (g, b) => g.width < b.width * 0.92,
  },
  {
    key: "spread",
    label: "Spread your lips as in “ee”",
    matches: (g, b) => g.width > b.width * 1.06,
  },
  {
    key: "rest",
    label: "Relax and close your lips",
    matches: (g, b) =>
      Math.abs(g.open - b.open) < 0.035 && Math.abs(g.width - b.width) < 0.045,
  },
];
const clamp = (x, low, high) => Math.max(low, Math.min(x, high));

// The three movement extremes and a final return to rest are an independent
// pass. Keep the existing profile until the entire pass succeeds.
export class MovementCapture {
  constructor(base) {
    this.base = base;
    this.index = 0;
    this.frames = [];
    this.extremes = {};
  }
  push(g, time) {
    const pose = poses[this.index];
    const base = this.base;
    const label = (p = pose) => String(this.index + 1) + "/4 · " + p.label;
    if (
      !calibrated(g, base) ||
      Math.abs(g.yaw) > 12 ||
      Math.abs(g.pitch - base.pitch) > 9
    ) {
      this.frames = [];
      return { label: "Look straight into the camera", progress: 0 };
    }
    if (!pose.matches(g, base)) {
      this.frames = [];
      return { label: label(), progress: 0 };
    }
    if (time - this.frames.at(-1)?.time > 250) this.frames = [];
    this.frames.push({ ...g, time });
    const progress = Math.min(
      1,
      this.frames.length / 10,
      (time - this.frames[0].time) / 650,
    );
    if (progress < 1) return { label: label() + " · hold", progress };
    const key = pose.key === "open" ? "open" : "width";
    const center = median(this.frames.map((f) => f[key]));
    const jitter = median(this.frames.map((f) => Math.abs(f[key] - center)));
    this.frames = [];
    if (jitter > 0.025)
      return { label: "Try again · " + pose.label, progress: 0 };
    this.extremes[pose.key] = center;
    this.index++;
    if (this.index < poses.length)
      return { label: label(poses[this.index]), progress: 0 };
    const { open, round, spread } = this.extremes;
    // A fraction of the observed range, bounded from below by measured
    // resting noise. The live segmenter uses these thresholds.
    const thresholds = {
      gap: clamp(
        (open - base.open) * 0.12,
        clamp(6 * base.noise.gap, 0.022, 0.055),
        0.065,
      ),
      width: clamp(
        (spread - round) * 0.17,
        clamp(6 * base.noise.width, 0.038, 0.09),
        0.105,
      ),
    };
    return {
      done: true,
      profile: { ...base, thresholds, poses: { open, round, spread } },
    };
  }
}

export function personalShape(g, base) {
  const { open, round, spread } = base.poses;
  if (g.open < base.open + Math.min(0.035, (open - base.open) * 0.12))
    return "closed";
  if (g.open > base.open + (open - base.open) * 0.6) return "open";
  if (g.width < base.width - (base.width - round) * 0.55) return "rounded";
  if (g.width > base.width + (spread - base.width) * 0.55) return "spread";
  return "parted";
}

// Compare an independent ruler reading with the model. Do not refit on it.
export function verifyDistance(samples, base, measured) {
  if (
    !base.cm ||
    !(measured >= 15 && measured <= 250) ||
    Math.abs(base.cm - measured) < 5
  )
    throw Error("Use a second distance at least 5 cm from the first.");
  const depths = samples.map((s) => calibrated(s, base)?.cm);
  if (depths.length < 15 || !depths.every(Number.isFinite))
    throw Error("Keep your face centered and retry.");
  const predicted = median(depths);
  if (median(depths.map((d) => Math.abs(d - predicted))) > predicted * 0.025)
    throw Error("Hold still and try the check again.");
  return {
    predicted,
    difference: predicted - measured,
    error: (100 * Math.abs(predicted - measured)) / measured,
  };
}

// Saved profiles must use the same coordinate system and threshold units.
export function restoreCalibration(record) {
  const b = record?.base;
  if (
    record?.version !== 1 ||
    !b ||
    ![
      b.w,
      b.h,
      b.span,
      b.width,
      b.open,
      b.chin,
      b.forward,
      b.pitch,
      b.noise?.gap,
      b.noise?.width,
      b.thresholds?.gap,
      b.thresholds?.width,
    ].every(Number.isFinite) ||
    b.w <= 0 ||
    b.h <= 0 ||
    b.span < 35 ||
    b.width <= 0 ||
    b.open < 0 ||
    b.open > 0.065 ||
    b.noise.gap < 0 ||
    b.noise.width < 0 ||
    b.thresholds.gap < 0.022 ||
    b.thresholds.gap > 0.065 ||
    b.thresholds.width < 0.038 ||
    b.thresholds.width > 0.105 ||
    (b.scale != null && !(Number.isFinite(b.scale) && b.scale > 0)) ||
    (b.cm != null && !(Number.isFinite(b.cm) && b.cm >= 15 && b.cm <= 250)) ||
    !["Pupil spacing", "Card", "Relative"].includes(b.source)
  )
    return null;
  const p = b.poses;
  if (
    p &&
    (![p.open, p.round, p.spread].every(Number.isFinite) ||
      p.open <= b.open ||
      p.round >= b.width ||
      p.spread <= b.width)
  )
    return null;
  return b;
}

export function movement(g, base) {
  if (!base.poses) return null;
  const { open, round, spread } = base.poses;
  return [
    (g.open - base.open) / (open - base.open),
    (g.width - base.width) / (spread - round),
  ];
}

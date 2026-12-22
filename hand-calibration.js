import { PINCH, readHand } from "./hand.js";

// Learns how far a person reaches and how close their fingers get in a pinch.
// Lengths of time are milliseconds.
const HOLD = 900,
  ROAM = 4000,
  PINCHES = 3;
// The reach a person needs for the menu, as shares of the picture's height.
const LEAST = { width: 0.55, height: 0.36 };
// Below this the hand leaves the picture and the lines go astray.
const FLOOR = 0.8;

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const at = (list, share) =>
  list.toSorted((a, b) => a - b)[Math.floor(share * (list.length - 1))];

// The area the fingertip covered, without the few strays at each end.
export function covered(points, aspect) {
  const least = { x: LEAST.width / aspect, y: LEAST.height };
  const span = (axis, end) => {
    const values = points.map((point) => clamp(point[axis], 0, end));
    const low = at(values, 0.03),
      high = at(values, 0.97);
    const size = Math.max(high - low, least[axis]);
    const start = clamp((low + high - size) / 2, 0, end - size);
    return { start, size, enough: high - low >= least[axis] * 0.7 };
  };
  const x = span("x", 1),
    y = span("y", FLOOR);
  return {
    area: { left: x.start, top: y.start, width: x.size, height: y.size },
    enough: x.enough && y.enough,
  };
}

// The pointer's limits for a pinch this tight and a finger bent this much.
export function pinchLimits(gap, bend) {
  const close = clamp(gap + 0.13, 0.22, 0.42);
  return { close, open: close + 0.15, bent: clamp(bend - 0.08, 0.5, PINCH.bent) };
}

// A saved calibration, or null if it does not look like one.
export function restoreHand(saved) {
  const { area, pinch } = saved ?? {};
  const within = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;
  const good =
    within(area?.left, 0, 1) &&
    within(area.top, 0, 1) &&
    within(area.width, 0.1, 1 - area.left + 1e-6) &&
    within(area.height, 0.1, 1 - area.top + 1e-6) &&
    within(pinch?.close, 0.2, 0.45) &&
    within(pinch.open, pinch.close + 0.1, 0.6) &&
    within(pinch.bent, 0.5, PINCH.bent);
  return good ? { area, pinch } : null;
}

export class HandCapture {
  step = 0;
  spent = 0; // time spent doing what the step asks
  last = null;
  points = [];
  pinches = [];
  low = null; // the tightest moment of the pinch going on
  gone = 0; // how long the hand has been out of sight

  // Call for every frame. Gives what to tell the person, how far along the step
  // is, the area covered so far, and at the end the profile.
  push({ time, hand, aspect }) {
    const passed = clamp(time - (this.last ?? time), 0, 100);
    this.last = time;
    const now = hand && readHand(hand, aspect);
    const steps = [this.open, this.reach, this.pinch];
    const out = steps[this.step].call(this, now, passed, aspect);
    const area = this.points.length > 5 ? covered(this.points, aspect).area : null;
    return { progress: 0, area, step: this.step, ...out };
  }
  next(label) {
    this.step++;
    this.spent = 0;
    return { label: `${this.step + 1}/3 · ${label}` };
  }
  open(now, passed) {
    const say = (label) => ({
      label: "1/3 · " + label,
      progress: this.spent / HOLD,
    });
    if (!now) return say("Hold up one open hand");
    if (now.size < 0.1) return say("Bring your hand closer");
    if (now.size > 0.5) return say("Move your hand back");
    if (!now.spread || now.gap < PINCH.open)
      return say("Open your hand, fingers apart");
    this.spent += passed;
    if (this.spent < HOLD) return say("Hold still");
    return this.next("Point, and move as far as is comfortable");
  }
  reach(now, passed, aspect) {
    if (now && now.bend > 0.8) {
      this.spent += passed;
      this.points.push({ x: now.x, y: now.y });
    }
    const progress = Math.min(1, this.spent / ROAM);
    const say = (label) => ({ label: "2/3 · " + label, progress });
    if (!now) return say("Show your hand");
    if (now.bend <= 0.8) return say("Point your index finger");
    // Someone who cannot reach further gets the smallest area, not a dead end.
    const { enough } = covered(this.points, aspect);
    if (progress < 1) return say("Point, and move as far as is comfortable");
    if (!enough && this.spent < ROAM * 2.5) return say("Reach a little further");
    return this.next("Pinch your thumb and finger, then open");
  }
  pinch(now, passed, aspect) {
    const count = () => ({
      label: `3/3 · Pinch, then open · ${this.pinches.length} of ${PINCHES}`,
      progress: this.pinches.length / PINCHES,
      pinching: !!this.low,
    });
    this.gone = now ? 0 : this.gone + passed;
    if (!now) {
      // Fingers hide each other in a pinch, so allow for a few lost frames.
      if (this.gone > 300) this.low = null;
      return { ...count(), label: "3/3 · Show your hand" };
    }
    if (this.low) {
      if (now.gap < this.low.gap) this.low = now;
      // The pointer needs the fingers to open this far too.
      if (now.gap > Math.max(PINCH.open, this.low.gap + 0.28)) {
        this.pinches.push(this.low);
        this.low = null;
      }
    } else if (now.gap < 0.42 && !now.beside) this.low = now;
    if (this.pinches.length < PINCHES) return count();
    // The loosest pinch has to count too.
    const gap = Math.max(...this.pinches.map((pinch) => pinch.gap));
    const bend = Math.min(...this.pinches.map((pinch) => pinch.bend));
    return {
      ...count(),
      profile: {
        area: covered(this.points, aspect).area,
        pinch: pinchLimits(gap, bend),
      },
    };
  }
}

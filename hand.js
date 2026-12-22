// Turns the 21 hand landmarks into a cursor, a click and thumb signs.
// Distances are shares of the hand's own size, so the space between the
// camera and the hand does not matter.
const TIP = 8;

// The part of the picture that covers the whole screen. Its width is a share
// of the picture's height, so it is the same reach on every camera. It stops
// well above the bottom because the hand hangs below the fingertip.
const BOX = { width: 0.8, top: 0.12, bottom: 0.6 };

// Touching fingertips measure about 0.17: the landmarks sit inside the tips.
const CLOSE = 0.3,
  OPEN = 0.45;
// A finger curling into a fist brushes past the thumb. In a real pinch it
// stops bending and stays.
const STAY = 80; // ms
// How much of the finger's length its tip is from its knuckle.
const EXTENDED = 0.9,
  BENDING = 0.8,
  PINCHED = 0.68,
  CURLED = 0.6;
const LOST = 400; // ms without a pointing hand before the cursor goes

const clamp = (v) => Math.min(1, Math.max(0, v));
const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Landmarks as shares of the picture's height. MediaPipe scales z like x.
function measure(hand, aspect) {
  const p = hand.map(({ x, y, z }) => [x * aspect, y, z * aspect]);
  const size = Math.max(between(p[0], p[9]), between(p[5], p[17]) * 1.4);
  const straight = (id) =>
    between(p[id], p[id + 3]) /
    (between(p[id], p[id + 1]) +
      between(p[id + 1], p[id + 2]) +
      between(p[id + 2], p[id + 3]));
  return { p, size, straight };
}

// One Euro filter: smooths a slow cursor hard and a fast one hardly at all.
// https://gery.casiez.net/1euro/
class Smooth {
  vx = 0;
  vy = 0;
  constructor(time, x, y) {
    Object.assign(this, { time, x, y });
  }
  push(time, x, y) {
    const dt = Math.max(1, time - this.time) / 1000;
    const share = (hertz) => 1 - Math.exp(-2 * Math.PI * hertz * dt);
    this.vx += share(1) * ((x - this.x) / dt - this.vx);
    this.vy += share(1) * ((y - this.y) / dt - this.vy);
    const follow = share(1 + 3 * Math.hypot(this.vx, this.vy));
    this.x += follow * (x - this.x);
    this.y += follow * (y - this.y);
    this.time = time;
  }
  stay(time, { x, y }) {
    Object.assign(this, { time, x, y, vx: 0, vy: 0 });
  }
}

export class Pointer {
  constructor() {
    this.reset();
  }
  reset() {
    this.cursor = null;
    this.trail = []; // recent cursor places and finger gaps
    this.hold = null; // where the cursor waits while the fingers close
    this.pinching = false;
    this.armed = false; // open fingers were seen, so a pinch may click
    this.closed = null; // the frame that began a pinch that may click
    this.seen = -Infinity;
  }
  push({ time, hand, aspect }) {
    if (time - this.seen > LOST) this.reset();
    let clicked = false;
    const now = hand && this.look(time, hand, aspect);
    if (!now) {
      this.armed = false;
      this.closed = null;
    } else {
      const closed = this.pinching
        ? !now.curled && now.gap < OPEN
        : !now.curled && !now.beside && now.gap < CLOSE;
      if (closed && !this.pinching && this.armed) this.closed = now;
      if (now.curled) this.closed = null;
      if (this.closed && now.bend < this.closed.bend - 0.06) this.closed = now;
      // A quick tap may open again before the next frame of a slow camera.
      clicked = !!this.closed && time - this.closed.time >= STAY;
      if (clicked || !closed) this.closed = null;
      this.pinching = closed;
      this.armed = !closed && !now.curled && (this.armed || now.gap > OPEN);
      this.steady(time, now);
      if (now.extended || closed || this.hold) this.move(time, now);
    }
    const { x = 0.5, y = 0.5 } = this.cursor ?? {};
    const { pinching } = this;
    return { visible: !!this.cursor, x, y, pinching, clicked };
  }
  look(time, hand, aspect) {
    const { p, size, straight } = measure(hand, aspect);
    // Depth is the least certain measure, so it counts half.
    const thumbTo = (id) => {
      const [x, y, z] = p[id].map((v, i) => v - p[4][i]);
      return Math.hypot(x, y, z / 2) / size;
    };
    const bend = straight(5),
      gap = thumbTo(TIP);
    return {
      time,
      bend,
      x: clamp((aspect / 2 - p[TIP][0]) / BOX.width + 0.5),
      y: clamp((p[TIP][1] - BOX.top) / (BOX.bottom - BOX.top)),
      gap,
      // In a fist the thumb lies on the side of the finger, not on its tip.
      beside: gap > thumbTo(6) * 0.8,
      extended: bend > (this.cursor ? BENDING : EXTENDED),
      curled: bend < (this.pinching ? CURLED : PINCHED),
    };
  }
  // Closing the fingers drags the fingertip off its target. Once the gap
  // starts to shrink, go back to the last place before it did and wait there.
  steady(time, { gap, x, y }) {
    if (this.hold) {
      if (this.pinching || gap < this.hold.low - 0.03) {
        this.hold.low = gap;
        this.hold.until = time + 400;
      }
      const open = !this.pinching && gap > this.hold.gap - 0.08;
      if (!open && time < this.hold.until) return;
      this.hold = null;
      this.trail = [];
    }
    while (this.trail.length && time - this.trail[0].time > 350)
      this.trail.shift();
    const widest = Math.max(...this.trail.map((spot) => spot.gap));
    if (this.pinching || gap < widest - 0.12) {
      const spot = this.trail.findLast((spot) => spot.gap > widest - 0.05);
      this.hold = { gap, x, y, ...spot, low: gap, until: time + 400 };
    }
  }
  move(time, { gap, x, y }) {
    this.seen = time;
    this.cursor ??= new Smooth(time, x, y);
    if (this.hold) this.cursor.stay(time, this.hold);
    else {
      this.cursor.push(time, x, y);
      this.trail.push({ time, gap, x: this.cursor.x, y: this.cursor.y });
    }
  }
}

// "yes" for a thumb up, "no" for a thumb down, null for any other hand.
function thumbSign(hand, aspect) {
  const { p, size, straight } = measure(hand, aspect);
  if ([5, 9, 13, 17].some((id) => straight(id) > CURLED)) return null;
  if (straight(1) < 0.75) return null;
  const along =
    (p[4][1] - p[2][1]) / Math.hypot(p[4][0] - p[2][0], p[4][1] - p[2][1]);
  if (Math.abs(along) < Math.cos((35 * Math.PI) / 180)) return null;
  // The thumb must stand clear of the fist, not lie along its side.
  const way = Math.sign(along);
  if (p.slice(5).some((q) => (p[4][1] - q[1]) * way < size * 0.3)) return null;
  return way < 0 ? "yes" : "no";
}

export class ThumbSigns {
  constructor() {
    this.reset();
  }
  reset() {
    this.sign = null;
    this.since = this.last = this.gone = null;
    this.fired = false;
  }
  push({ time, hand, aspect }) {
    const sign = hand ? thumbSign(hand, aspect) : null;
    if (this.sign && sign !== this.sign) {
      this.gone ??= time;
      if (time - this.gone < 200) return null;
      this.reset();
    }
    if (!sign) return null;
    if (!this.sign || time - this.last > 250) this.since = time;
    this.sign = sign;
    this.last = time;
    this.gone = null;
    if (this.fired || time - this.since < 500) return null;
    this.fired = true;
    return sign;
  }
}

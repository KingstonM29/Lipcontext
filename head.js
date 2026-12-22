// Points the skull holds still. Talking moves the lips, jaw and nose tip,
// so none of those are used.
const BRIDGE = [168, 6, 197],
  TEMPLES = [127, 356],
  EYES = [33, 263];

const degrees = (radians) => (radians * 180) / Math.PI;

// Which way the head points, in degrees, as seen in the unmirrored image:
//   yaw    + the nose points to the image's right (the person's own left)
//   pitch  + the nose points down
//   roll   + the head leans clockwise, so the eye on the image's right drops
// It compares the bridge of the nose with the temples about 8 cm behind it.
// Their offset is seen directly, which is steadier than estimated depth.
export function headPose(face, aspect) {
  if (!face) return null;
  const middle = (ids) =>
    ["x", "y", "z"].map(
      (k) =>
        (ids.reduce((sum, id) => sum + face[id][k], 0) / ids.length) *
        (k === "y" ? 1 : aspect),
    );
  const [right, left] = EYES.map((id) => middle([id]));
  const roll = Math.atan2(left[1] - right[1], left[0] - right[0]);
  const back = middle(TEMPLES);
  const [x, y, z] = middle(BRIDGE).map((v, i) => v - back[i]);
  // Level the head first, so that leaning it is not read as turning it.
  const across = x * Math.cos(roll) + y * Math.sin(roll),
    down = y * Math.cos(roll) - x * Math.sin(roll);
  return {
    yaw: degrees(Math.atan2(across, -z)),
    pitch: degrees(Math.atan2(down, Math.hypot(across, z))),
    roll: degrees(roll),
  };
}

// Times are in milliseconds and sizes in degrees.
const MEMORY = 2500, // how much of the past is searched for a gesture
  GAP = 250, // a longer break in the frames starts over
  TURN = 2.5, // smaller reversals are jitter
  QUICKEST = 90, // from one swing to the next; faster is a tracking slip
  SLOWEST = 360, // slower is swaying or looking around
  EVEN = 0.35, // the smallest swing, as a share of the largest
  STRAY = 0.6, // movement allowed on the other axes, as a share too
  STILL = { time: 400, size: 4 };

// A gesture is four swings: aside, across, across and back, or down and up
// twice. Its first and last swing are often only half as wide as the others.
const SWINGS = 4,
  SHAKE = { axis: "yaw", others: ["pitch", "roll"], size: 5, speed: 45 },
  NOD = { axis: "pitch", others: ["yaw", "roll"], size: 5, speed: 20 },
  // How much larger and faster it must be while the lips move. Shaking moves
  // the mouth too, so a high bar here misses gentle shakes.
  SPEAKING = 1.1;

const range = (samples, axis) => {
  const values = samples.map((s) => s.pose[axis]);
  return Math.max(...values) - Math.min(...values);
};

// Splits a movement at its turning points. `middle` is when each swing was
// half done: unlike the turning points, it is clear even after a rest.
function swings(samples, axis) {
  const at = (i) => samples[i].pose[axis];
  const out = [];
  let from = 0,
    to = 0;
  const add = () => {
    const half = (at(from) + at(to)) / 2,
      way = Math.sign(at(to) - at(from));
    let i = to;
    while (i > from + 1 && (at(i - 1) - half) * way > 0) i--;
    const [a, b] = [samples[i - 1], samples[i]];
    const share = (half - a.pose[axis]) / (b.pose[axis] - a.pose[axis]);
    out.push({
      size: at(to) - at(from),
      middle: a.time + share * (b.time - a.time),
    });
  };
  for (let i = 1; i < samples.length; i++) {
    if ((at(i) - at(to)) * (at(to) - at(from)) >= 0) to = i;
    else if (Math.abs(at(i) - at(to)) >= TURN) {
      add();
      from = to;
      to = i;
    }
  }
  if (at(to) !== at(from)) add();
  return out;
}

// Finds one deliberate head shake ("no") or nod ("yes") at a time. A false
// "no" interrupts someone, so when unsure it says nothing.
export class HeadSigns {
  constructor() {
    this.reset();
  }
  reset() {
    this.samples = [];
    this.time = -Infinity;
    this.waiting = false;
  }
  push({ time, pose, speaking }) {
    this.time = time;
    if (!pose) return null;
    const last = this.samples.at(-1)?.time ?? time;
    if (time < last || time - last > GAP) this.samples = [];
    this.samples.push({ time, pose, speaking });
    while (time - this.samples[0].time > MEMORY) this.samples.shift();

    const since = (ms) => this.samples.filter((s) => time - s.time <= ms);
    const widest = (samples) =>
      Math.max(...["yaw", "pitch", "roll"].map((axis) => range(samples, axis)));

    if (this.waiting) {
      const seen = time - this.samples[0].time >= STILL.time;
      if (seen && widest(since(STILL.time)) < STILL.size) {
        this.waiting = false;
        this.samples = this.samples.slice(-1);
      }
      return null;
    }
    const sign = this.matches(SHAKE) ? "no" : this.matches(NOD) ? "yes" : null;
    if (sign) this.waiting = true;
    return sign;
  }
  matches({ axis, others, size, speed }) {
    const found = swings(this.samples, axis).slice(-SWINGS);
    if (found.length < SWINGS) return false;
    const beats = found.map((s) => s.middle),
      sizes = found.map((s) => Math.abs(s.size)),
      largest = Math.max(...sizes);
    const during = this.samples.filter((s) => s.time >= beats[0] - SLOWEST / 2);
    // Lips that move at the same time may be talking, or only shaken along.
    const strict = during.some((s) => s.speaking) ? SPEAKING : 1;
    // Degrees a second, averaged from the middle of the first swing to the last.
    const path = sizes[0] / 2 + sizes[1] + sizes[2] + sizes[3] / 2;
    const pace = (1000 * path) / (beats[3] - beats[0]);
    const waits = beats.map((b, i) => (beats[i + 1] ?? this.time) - b);
    return (
      Math.min(...sizes) >= Math.max(size * strict, largest * EVEN) &&
      pace >= speed * strict &&
      Math.max(...waits) <= SLOWEST &&
      Math.min(...waits.slice(0, -1), waits.at(-1) * 2) >= QUICKEST &&
      others.every((other) => range(during, other) <= largest * STRAY) &&
      (axis === "yaw" || found.at(-1).size < 0) // a nod ends on the way up
    );
  }
}

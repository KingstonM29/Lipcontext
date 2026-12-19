// Names what a camera can see. This is feedback only: the sentence model
// reads the mouth picture itself and never sees these labels.
export const SHAPES = [
  { id: "closed", name: "Lips closed", sounds: "p b m" },
  { id: "parted", name: "Slightly open", sounds: "t d s n" },
  { id: "open", name: "Open wide", sounds: "ah" },
  { id: "rounded", name: "Rounded", sounds: "oo w" },
  { id: "spread", name: "Spread", sounds: "ee" },
];

// Adult irises are all close to 11.7 mm wide, which gives a first estimate.
// Bank cards follow ISO 7810 and are always 85.6 mm wide, which beats it.
const IRIS_MM = 11.7,
  CARD_MM = 85.6;

// x and y are scaled separately because landmarks are normalized to the
// picture's sides.
function ruler(face, w, h) {
  const point = (id) => [face[id].x * w, face[id].y * h];
  const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const middle = (a, b) => point(a).map((v, i) => (v + point(b)[i]) / 2);
  return {
    size: (a, b) => between(point(a), point(b)),
    eyes: between(middle(33, 133), middle(362, 263)),
  };
}

// Sizes are relative to the space between the eyes. That space never changes
// and tracks about ten times more steadily than the width of an iris.
export function measure(face, w, h) {
  const { size, eyes } = ruler(face, w, h);
  const iris =
    face.length >= 478 ? (size(469, 471) + size(474, 476)) / 2 : null;
  const yaw = Math.atan2(
    (face[263].z - face[33].z) * w,
    Math.abs(face[263].x - face[33].x) * w,
  );
  return {
    open: size(13, 14) / eyes,
    width: size(61, 291) / eyes,
    nose: size(129, 358) / eyes,
    cheeks: size(234, 454) / eyes,
    jaw: size(172, 397) / eyes,
    eyesByIris: iris ? (eyes * IRIS_MM) / iris : null,
    // Past 15 degrees, widths read more than 3% too small.
    turned: Math.abs(yaw) > (15 * Math.PI) / 180,
  };
}

const median = (values) =>
  values.length
    ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
    : null;

// Millimetres between the eyes: measured with a card, or estimated from the
// iris over many frames.
export class Scale {
  estimates = [];
  constructor(measured = null) {
    this.measured = measured;
  }
  push(estimate) {
    if (estimate == null) return;
    this.estimates.push(estimate);
    if (this.estimates.length > 150) this.estimates.shift();
  }
  get calibrated() {
    return this.measured != null;
  }
  get eyeMm() {
    return this.measured ?? median(this.estimates);
  }
}

// Adult eyes are about 50 to 78 mm apart. Anything else is a bad marking.
export const plausibleEyes = (mm) => mm >= 50 && mm <= 78;
export function cardScale(face, w, h, left, right) {
  const card = Math.hypot(left[0] - right[0], left[1] - right[1]);
  const mm = (ruler(face, w, h).eyes * CARD_MM) / card;
  return plausibleEyes(mm) ? mm : null;
}

export function shape({ open, width }, resting) {
  if (open < 0.025) return "closed";
  const stretch = width / resting;
  if (open > 0.2) return "open";
  if (stretch < 0.88) return "rounded";
  if (stretch > 1.08) return "spread";
  return "parted";
}

// The median of recent widths, about ten seconds at 30 frames a second.
export class Neutral {
  widths = [];
  push(width) {
    this.widths.push(width);
    if (this.widths.length > 300) this.widths.shift();
  }
  get value() {
    return median(this.widths);
  }
}

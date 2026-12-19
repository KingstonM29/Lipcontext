// Names what a camera can see. This is feedback only: the sentence model
// reads the mouth picture itself and never sees these labels.
export const SHAPES = [
  { id: "closed", name: "Lips closed", sounds: "p b m" },
  { id: "parted", name: "Slightly open", sounds: "t d s n" },
  { id: "open", name: "Open wide", sounds: "ah" },
  { id: "rounded", name: "Rounded", sounds: "oo w" },
  { id: "spread", name: "Spread", sounds: "ee" },
];

// Adult irises are all close to 11.7 mm wide, which gives a rough scale.
const IRIS_MM = 11.7;

// Distances are relative to the space between the eyes. x and y are scaled
// separately because landmarks are normalized to the picture's sides.
export function measure(face, w, h) {
  const point = (id) => [face[id].x * w, face[id].y * h];
  const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const size = (a, b) => between(point(a), point(b));
  const middle = (a, b) => point(a).map((v, i) => (v + point(b)[i]) / 2);
  const eyes = between(middle(33, 133), middle(362, 263));
  const open = size(13, 14),
    width = size(61, 291);
  const iris =
    face.length >= 478 ? (size(469, 471) + size(474, 476)) / 2 : null;
  const mm = iris ? IRIS_MM / iris : null;
  return {
    open: open / eyes,
    width: width / eyes,
    openMm: mm && open * mm,
    widthMm: mm && width * mm,
  };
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
    const sorted = [...this.widths].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }
}

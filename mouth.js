import { SIDE, PIXELS } from "./speech.js";
export const OUTER = [
  61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84,
  181, 91, 146,
];
export const INNER = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87,
  178, 88, 95,
];

export function draw(ctx, face) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (!face) return;
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.4, w / 510);
  ctx.fillStyle = ctx.strokeStyle = "#ffffff";
  for (const ring of [OUTER, INNER]) {
    ctx.beginPath();
    for (const id of ring) ctx.lineTo(face[id].x * w, face[id].y * h);
    ctx.closePath();
    ctx.stroke();
    for (const id of ring) {
      ctx.beginPath();
      ctx.arc(
        face[id].x * w,
        face[id].y * h,
        ctx.lineWidth * 1.55,
        0,
        2 * Math.PI,
      );
      ctx.fill();
    }
  }
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  OUTER.forEach((id, i) => {
    ctx.moveTo(face[id].x * w, face[id].y * h);
    const p = face[INNER[i]];
    ctx.lineTo(p.x * w, p.y * h);
  });
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// Align the eyes to the training reference (~54 px apart), keeping
// mouth motion relative to the nose and eyes. Never crop the overlay.
export function makeCropper() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let smoothed;
  return (video, face, time) => {
    const point = (id) => [
      face[id].x * video.videoWidth,
      face[id].y * video.videoHeight,
    ];
    const mean = (a, b) => point(a).map((x, i) => (x + point(b)[i]) / 2);
    const [x, y] = mean(33, 133),
      [u, v] = mean(362, 263);
    const dist = Math.hypot(u - x, v - y);
    const [mx, my] = mean(61, 291);
    if (
      dist < 30 ||
      Math.min(mx, video.videoWidth - mx, my, video.videoHeight - my) <
        dist * 0.48
    )
      return;
    const angle = Math.atan2(v - y, u - x);
    const raw = [54.3 / dist, angle, mx - (x + u) / 2, my - (y + v) / 2];
    smoothed = smoothed
      ? raw.map((a, i) => smoothed[i] * 0.75 + a * 0.25)
      : raw;
    const [scale, rotation, dx, dy] = smoothed;
    ctx.resetTransform();
    ctx.clearRect(0, 0, SIDE, SIDE);
    ctx.translate(SIDE / 2, SIDE / 2);
    ctx.scale(scale, scale);
    ctx.rotate(-rotation);
    ctx.translate(-(x + u) / 2 - dx, -(y + v) / 2 - dy);
    ctx.drawImage(video, 0, 0);
    const rgba = ctx.getImageData(0, 0, SIDE, SIDE).data;
    const pixels = new Uint8Array(PIXELS);
    for (let i = 0, j = 0; i < PIXELS; i++, j += 4)
      pixels[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
    const size = (a, b) =>
      Math.hypot(...point(a).map((z, i) => z - point(b)[i])) / dist;
    return { time, pixels, gap: size(13, 14), width: size(61, 291) };
  };
}

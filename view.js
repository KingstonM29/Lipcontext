import { INNER, OUTER } from "./mouth.js";
import { makeMesh } from "./mesh.js";
import { Neutral, SHAPES, measure, shape } from "./shapes.js";
import { SIDE } from "./speech.js";

const LINE = "#ffffff",
  SOFT = "#ffffffa6";
const TRACE_MS = 5000;
const $ = (id) => document.getElementById(id);
const mix = (old, next, amount) =>
  old == null ? next : old + (next - old) * amount;
const pencil = (id) => $(id).getContext("2d");

// Draws the camera guides and the mouth panels. It only reads landmarks and
// the model's picture, so it cannot change what gets recognized.
export function makeView(stage, lens, ctx, edges) {
  const mesh = makeMesh($("mesh"), edges),
    model = pencil("model"),
    trace = pencil("trace");
  const picture = model.createImageData(SIDE, SIDE);
  const rows = new Map(
    SHAPES.map(({ id, name, sounds }) => {
      const row = document.createElement("li");
      const icon = document.createElement("i");
      icon.className = "lips " + id;
      const label = document.createElement("span");
      label.textContent = name;
      const hint = document.createElement("small");
      hint.textContent = sounds;
      row.append(icon, label, hint);
      $("shapes").append(row);
      return [id, row];
    }),
  );
  let zoom, neutral, history, shown, size;
  clear();

  function clear() {
    zoom = null;
    neutral = new Neutral();
    history = [];
    shown = 0;
    mesh?.clear();
    size = {};
    lens.style.transform = "";
    for (const c of [ctx, model, trace])
      c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    for (const row of rows.values()) row.classList.remove("on");
    for (const id of ["openSize", "widthSize", "fps"]) $(id).textContent = "–";
    $("fps").classList.remove("low");
  }

  // Bring the face close without moving the video the model reads.
  function frameFace(face, w, h) {
    const W = stage.clientWidth,
      H = stage.clientHeight,
      fit = Math.max(W / w, H / h);
    const at = (id) => [
      W - ((face[id].x * w - w / 2) * fit + W / 2),
      (face[id].y * h - h / 2) * fit + H / 2,
    ];
    const [a, b, nose] = [at(33), at(263), at(2)];
    const eyes = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const scale = Math.min(3, Math.max(1, (0.36 * Math.min(W, H)) / eyes));
    const edge = (length, center) =>
      Math.min(0, Math.max(length * (1 - scale), length / 2 - center * scale));
    const next = [scale, edge(W, nose[0]), edge(H, nose[1])];
    zoom = next.map((value, i) => mix(zoom?.[i], value, 0.08));
    lens.style.transform = `translate(${zoom[1]}px,${zoom[2]}px) scale(${zoom[0]})`;
    return 1 / (fit * zoom[0]); // Camera pixels in one screen pixel
  }

  function overlay(face, w, h, unit, { outline, guides }) {
    const density = ctx.canvas.width / w;
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const p = (id) => [face[id].x * w, face[id].y * h];
    const line = (points, color, width = 1.3, dash = []) => {
      ctx.beginPath();
      for (const point of points) ctx.lineTo(...point);
      ctx.strokeStyle = color;
      ctx.lineWidth = width * unit;
      ctx.setLineDash(dash.map((d) => d * unit));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const dot = (point, color, radius = 3.2) => {
      ctx.beginPath();
      ctx.arc(...point, radius * unit, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    };
    const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const beyond = (a, b, t) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
    ];
    if (guides) {
      const left = middle(p(33), p(133)),
        right = middle(p(362), p(263)),
        center = middle(left, right);
      const across = [right[0] - left[0], right[1] - left[1]];
      line([beyond(center, left, 6), beyond(center, right, 6)], SOFT);
      // The midline stays square to the eyes, so a tilted head is easy to see.
      const down = [-across[1], across[0]];
      line(
        [-3, 5].map((t) => [center[0] + down[0] * t, center[1] + down[1] * t]),
        SOFT,
      );
      for (const [eye, nose, corner] of [
        [133, 98, 61],
        [362, 327, 291],
      ]) {
        line([p(eye), p(corner)], SOFT);
        line([p(corner), beyond(p(eye), p(corner), 1.5)], SOFT, 1.3, [
          3, 4,
        ]);
        for (const id of [eye, nose, corner]) dot(p(id), LINE);
      }
    }
    if (outline) {
      ctx.lineJoin = "round";
      line(OUTER.slice(0, 11).map(p), LINE, 1.8);
      line([...OUTER.slice(10), OUTER[0]].map(p), LINE, 1.8);
      line([...INNER, INNER[0]].map(p), LINE, 1.5);
    }
    if (guides && size.openMm != null) {
      // The canvas is mirrored with the video, so flip the text back.
      const [x, y] = p(291);
      ctx.save();
      ctx.translate(x + 12 * unit, y);
      ctx.scale(-unit, unit);
      ctx.textAlign = "right";
      ctx.font = "600 13px system-ui";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#000000cc";
      ctx.fillStyle = "#fff";
      const text = `${Math.round(size.widthMm)} × ${Math.round(size.openMm)} mm`;
      ctx.strokeText(text, 0, 26);
      ctx.fillText(text, 0, 26);
      ctx.restore();
    }
  }

  function showPicture(pixels) {
    for (let i = 0; i < pixels.length; i++)
      picture.data.set([pixels[i], pixels[i], pixels[i], 255], i * 4);
    model.putImageData(picture, 0, 0);
  }

  function drawTrace(now) {
    const { width: W, height: H } = trace.canvas;
    trace.clearRect(0, 0, W, H);
    for (const [key, color, low, high] of [
      ["width", "#8a8a90", 0.5, 1.1],
      ["open", LINE, 0, 0.45],
    ]) {
      trace.beginPath();
      let last = null;
      for (const item of history) {
        const x = W * (1 - (now - item.time) / TRACE_MS);
        const t = Math.min(1, Math.max(0, (item[key] - low) / (high - low)));
        const y = H - 6 - t * (H - 12);
        // Leave a gap where the face was out of view.
        if (last === null || item.time - last > 250) trace.moveTo(x, y);
        else trace.lineTo(x, y);
        last = item.time;
      }
      trace.strokeStyle = color;
      trace.lineWidth = 3;
      trace.stroke();
    }
  }

  function update(face, frame, time, fps, options) {
    const { videoWidth: w, videoHeight: h } = options.video;
    if (!face) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      return;
    }
    const m = measure(face, w, h);
    neutral.push(m.width);
    // Iris size jitters by a pixel, so ease the numbers people read.
    for (const key of ["openMm", "widthMm"])
      size[key] = m[key] == null ? null : mix(size[key], m[key], 0.3);
    overlay(face, w, h, frameFace(face, w, h), options);
    if (frame) showPicture(frame.pixels);
    mesh?.update(face, w, h, time);
    history.push({ time, open: m.open, width: m.width });
    while (time - history[0].time > TRACE_MS) history.shift();
    drawTrace(time);
    const current = shape(m, neutral.value);
    for (const [id, row] of rows) row.classList.toggle("on", id === current);
    if (time - shown < 150) return;
    shown = time;
    const mm = (value) => (value == null ? "–" : Math.round(value) + " mm");
    $("openSize").textContent = mm(size.openMm);
    $("widthSize").textContent = mm(size.widthMm);
    $("fps").textContent = fps ? fps + " fps" : "–";
    $("fps").classList.toggle("low", !!fps && fps < 25);
  }
  return { update, clear };
}

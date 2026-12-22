import { personalShape } from "./calibration.js";
import { calibrationPanel } from "./calibration-panel.js";
import { INNER, OUTER } from "./mouth.js";
import { makeMesh } from "./mesh.js";
import { Neutral, SHAPES, Scale, measure, shape } from "./shapes.js";
import { SIDE } from "./speech.js";

// Each line shares its color with the number it explains (see live.css).
const css = getComputedStyle(document.documentElement);
const [EYES, WIDTH, HEIGHT, FACE, LIPS, HAND] = [
  "eyes",
  "width",
  "height",
  "face",
  "lips",
  "hand",
].map((name) => css.getPropertyValue("--" + name).trim());
const TRACE_MS = 5000;
// The thumb, the fingers and the palm, as chains of hand landmarks.
const THUMB = [1, 2, 3, 4],
  INDEX = [5, 6, 7, 8];
const REST = [
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
  [0, 1, 5, 9, 13, 17, 0],
];
const $ = (id) => document.getElementById(id);
const mix = (old, next, amount) =>
  old == null ? next : old + (next - old) * amount;
const pencil = (id) => $(id).getContext("2d");

// Calibration adjusts the movement gate. It never draws into decoder input.
// Mouth sizes show tenths: they move by only a few millimetres.
const SIZES = { open: 1, width: 1, nose: 0, cheeks: 0, jaw: 0, eyes: 0 };

// `layers` are the video and the lines over it, which move together.
export function makeView(stage, layers, ctx, edges) {
  let scale = new Scale();
  const calibration = calibrationPanel(() => scale.measured);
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
  let view, zoom, fit, unit, neutral, history, shown, size;
  clear();

  function clear() {
    calibration.clear();
    view = [];
    zoom = null;
    neutral = new Neutral();
    history = [];
    shown = 0;
    mesh?.clear();
    size = {};
    for (const layer of layers) layer.removeAttribute("style");
    for (const c of [ctx, model, trace])
      c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    for (const row of rows.values()) row.classList.remove("on");
    for (const id of [...Object.keys(SIZES).map((key) => key + "Size"), "fps"])
      $(id).textContent = "–";
    $("fps").classList.remove("low");
  }

  // Bring the face close without moving the video the model reads. With `area`,
  // a part of the picture, show that instead so a hand can be seen in it.
  function framePicture(face, area, w, h) {
    const W = stage.clientWidth,
      H = stage.clientHeight;
    fit = Math.max(W / w, H / h);
    // The whole picture sits behind the stage, so any part can be centered.
    if (W !== view[0] || H !== view[1]) {
      view = [W, H];
      zoom = null;
      for (const { style } of layers) {
        style.width = w * fit + "px";
        style.height = h * fit + "px";
      }
    }
    let enlarge, center;
    if (area) {
      const across = area.width * w * fit,
        down = area.height * h * fit;
      enlarge = Math.min(W / across, H / down);
      center = [
        (area.left + area.width / 2) * w * fit,
        (area.top + area.height / 2) * h * fit,
      ];
    } else if (face) {
      const at = (id) => [(1 - face[id].x) * w * fit, face[id].y * h * fit];
      const [a, b] = [at(33), at(263)];
      center = at(164);
      enlarge = (0.42 * Math.min(W, H)) / Math.hypot(a[0] - b[0], a[1] - b[1]);
    } else return;
    enlarge = Math.min(3, Math.max(1, enlarge));
    const place = (stage, picture, middle) =>
      Math.min(
        0,
        Math.max(stage - picture * enlarge, stage / 2 - middle * enlarge),
      );
    const next = [
      enlarge,
      place(W, w * fit, center[0]),
      place(H, h * fit, center[1]),
    ];
    zoom = next.map((value, i) => mix(zoom?.[i], value, area ? 0.25 : 0.08));
    for (const { style } of layers)
      style.transform = `translate(${zoom[1]}px,${zoom[2]}px) scale(${zoom[0]})`;
    unit = 1 / (fit * zoom[0]); // Camera pixels in one screen pixel
  }

  function line(points, color, width = 1.3, dash = []) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...point);
    ctx.setLineDash(dash.map((d) => d * unit));
    // A dark edge keeps the line readable on any skin tone or background.
    ctx.strokeStyle = "#00000059";
    ctx.lineWidth = (width + 1) * unit;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width * unit;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function dot(point, color, radius = 3.2) {
    ctx.beginPath();
    ctx.arc(...point, radius * unit, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }

  // The hand in the same kind of lines as the face, over what update() drew.
  // The thumb and index finger do the choosing, so they stand out, and turn
  // white while they pinch.
  function hand(points, { pinching, area }, w, h) {
    if (!zoom) return;
    const p = ({ x, y }) => [x * w, y * h];
    ctx.lineJoin = ctx.lineCap = "round";
    if (area) {
      const { left, top, width, height } = area;
      const corner = (x, y) => p({ x: 1 - left - x * width, y: top + y * height });
      const box = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
      line([...box, box[0]], HAND, 1.8, [6, 7]);
    }
    if (points) {
      const at = (id) => p(points[id]);
      const strong = pinching ? "#fff" : HAND;
      for (const chain of REST) line(chain.map(at), HAND, 1.6);
      for (const chain of [THUMB, INDEX]) line(chain.map(at), strong, 3);
      if (pinching) line([at(4), at(8)], strong, 3);
      for (let id = 0; id < points.length; id++) dot(at(id), HAND, 2.4);
      for (const id of [4, 8]) dot(at(id), strong, 4.5);
    }
    ctx.lineCap = "butt";
  }

  function overlay(face, w, h, { outline, guides }) {
    const p = (id) => [face[id].x * w, face[id].y * h];
    const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const beyond = (a, b, t) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
    ];
    if (guides) {
      const left = face[468] ? p(468) : middle(p(33), p(133));
      const right = face[473] ? p(473) : middle(p(362), p(263));
      const center = middle(left, right);
      const down = [left[1] - right[1], right[0] - left[0]];
      line(
        [beyond(center, left, 2), beyond(center, right, 2)],
        EYES,
        1.8,
        [5, 4],
      );
      line(
        [-1.2, 2.1].map((t) => [
          center[0] + down[0] * t,
          center[1] + down[1] * t,
        ]),
        EYES,
        1.8,
        [5, 4],
      );
      for (const pt of [left, right]) dot(pt, EYES, 3);
      dot(p(152), FACE, 3);
      for (const [a, b] of [
        [129, 358],
        [234, 454],
        [172, 397],
      ]) {
        const A = p(a),
          B = p(b);
        for (const [start, end] of [
          [A, B],
          [B, A],
        ]) {
          line([start, beyond(start, end, 0.13)], FACE, 2.2);
          dot(start, FACE, 2.8);
        }
      }
      line([p(61), p(291)], WIDTH, 1.8);
      line([p(2), p(0)], HEIGHT, 1.7);
      line([p(13), p(14)], HEIGHT, 1.8);
      for (const id of [61, 291]) dot(p(id), WIDTH, 2.8);
      for (const id of [2, 0, 13, 14, 17]) dot(p(id), HEIGHT, 2.1);
    }
    if (outline) {
      ctx.lineJoin = "round";
      line(OUTER.slice(0, 11).map(p), LIPS, 1.8);
      line([...OUTER.slice(10), OUTER[0]].map(p), LIPS, 1.8);
      line([...INNER, INNER[0]].map(p), LIPS, 1.5);
    }
    if (guides && size.open != null) {
      // The canvas is mirrored with the video, so flip the text back.
      const [x, y] = p(291);
      ctx.save();
      ctx.translate(x + 12 * unit, y);
      ctx.scale(-unit, unit);
      ctx.textAlign = "right";
      ctx.font = "600 13px system-ui";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#000000cc";
      // Right to left: opening, then width.
      let x0 = 0;
      for (const [text, color] of [
        [` × ${size.open.toFixed(1)} ${size.unit}`, HEIGHT],
        [`≈ ${size.width.toFixed(1)}`, WIDTH],
      ]) {
        ctx.fillStyle = color;
        ctx.strokeText(text, x0, 26);
        ctx.fillText(text, x0, 26);
        x0 -= ctx.measureText(text).width;
      }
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
      ["width", WIDTH, 0.5, 1.1],
      ["open", HEIGHT, 0, 0.45],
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
    const { base, values, g, collecting } = calibration.update(
      face,
      frame,
      time,
      w,
      h,
      options.expressions,
    );
    framePicture(face, options.area, w, h);
    const density = ctx.canvas.width / w;
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!face) {
      size = {};
      mesh?.clear();
      model.clearRect(0, 0, SIDE, SIDE);
      for (const row of rows.values()) row.classList.remove("on");
      for (const key in SIZES) $(key + "Size").textContent = "–";
      return collecting;
    }
    const m = measure(face, w, h);
    neutral.push(m.width);
    if (!m.turned) scale.push(m.eyesByIris);
    // Widths read short on a turned head, so show nothing instead.
    const mm = base
      ? values
        ? (base.scale ?? 100)
        : null
      : m.turned
        ? null
        : scale.eyeMm;
    size.unit = values?.unit ?? "mm";
    for (const key in SIZES)
      size[key] = mm && (key === "eyes" ? mm : m[key] * mm);
    if (values) {
      size.open = values.open;
      size.width = values.width;
    }
    overlay(face, w, h, options);
    if (frame) showPicture(frame.pixels);
    mesh?.update(face, w, h, time);
    history.push({ time, open: m.open, width: m.width });
    while (time - history[0].time > TRACE_MS) history.shift();
    drawTrace(time);
    const current = values
      ? base.poses
        ? personalShape(g, base)
        : shape(g, base.width)
      : shape(m, neutral.value);
    for (const [id, row] of rows) row.classList.toggle("on", id === current);
    if (time - shown < 150) return collecting;
    shown = time;
    for (const [key, digits] of Object.entries(SIZES))
      $(key + "Size").textContent =
        size[key] == null
          ? "–"
          : "≈ " + size[key].toFixed(digits) + " " + size.unit;
    $("scaleNote").textContent = base
      ? values
        ? base.scale
          ? base.source + " scale"
          : "% of eye spacing"
        : "Face the camera to measure."
      : m.turned
        ? "Face the camera to measure."
        : scale.calibrated
          ? "Card scale · approximate"
          : "Estimated from a typical iris.";
    $("fps").textContent = fps ? fps + " fps" : "–";
    $("fps").classList.toggle("low", !!fps && fps < 25);
    return collecting;
  }
  const calibrate = (eyeMm) => (scale = new Scale(eyeMm));
  // The part of the picture on screen, as shares of the mirrored picture.
  function area(w, h) {
    if (!zoom) return undefined;
    const [W, H] = view,
      across = w * fit * zoom[0],
      down = h * fit * zoom[0];
    return {
      left: -zoom[1] / across,
      top: -zoom[2] / down,
      width: W / across,
      height: H / down,
    };
  }
  return { update, clear, calibrate, hand, area };
}

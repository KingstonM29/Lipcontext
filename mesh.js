import { INNER, OUTER } from "./mouth.js";

// The tracker lists its mesh as edges, three in a row for each triangle.
export function triangles(edges) {
  const faces = [];
  for (let i = 0; i + 2 < edges.length; i += 3)
    faces.push([
      ...new Set(
        edges.slice(i, i + 3).flatMap(({ start, end }) => [start, end]),
      ),
    ]);
  return faces;
}

// How many mesh steps each nearby point is from the starting points.
export function rings(faces, start, limit) {
  const distance = new Map(start.map((id) => [id, 0]));
  for (let step = 1; step <= limit; step++) {
    const found = new Set();
    for (const face of faces)
      if (face.some((id) => distance.get(id) === step - 1))
        for (const id of face) if (!distance.has(id)) found.add(id);
    for (const id of [...found].sort((a, b) => a - b)) distance.set(id, step);
  }
  return distance;
}

// Average surface direction at each point, turned toward the viewer (+z).
export function normals(points, faces) {
  const out = new Float32Array(points.length);
  for (const [a, b, c] of faces) {
    const [u, v] = [b, c].map((id) =>
      [0, 1, 2].map((k) => points[id * 3 + k] - points[a * 3 + k]),
    );
    const n = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const sign = n[2] < 0 ? -1 : 1;
    for (const id of [a, b, c])
      for (let k = 0; k < 3; k++) out[id * 3 + k] += sign * n[k];
  }
  for (let i = 0; i < out.length; i += 3) {
    const size = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    for (let k = 0; k < 3; k++) out[i + k] = out[i + k] / size + 0;
  }
  return out;
}

const VERTEX = `
attribute vec3 point; attribute vec3 normal; attribute vec2 look;
uniform vec2 turn; uniform vec2 scale;
varying vec3 n; varying vec2 l;
vec3 rotate(vec3 p) {
  float a = cos(turn.x), b = sin(turn.x), c = cos(turn.y), d = sin(turn.y);
  p = vec3(a * p.x + b * p.z, p.y, a * p.z - b * p.x);
  return vec3(p.x, c * p.y - d * p.z, c * p.z + d * p.y);
}
void main() {
  vec3 p = rotate(point);
  n = rotate(normal); l = look;
  float depth = 1.0 - p.z * 0.22;
  gl_Position = vec4(p.xy * scale, -p.z * 0.3, depth);
}`;
const FRAGMENT = `
precision mediump float;
varying vec3 n; varying vec2 l;
uniform vec3 back; uniform float line;
void main() {
  vec3 d = normalize(n);
  float key = max(0.0, dot(d, normalize(vec3(-0.5, 0.7, 0.75))));
  float rim = pow(1.0 - abs(d.z), 2.0) * 0.22;
  float shine = pow(max(0.0, dot(d, normalize(vec3(-0.2, 0.45, 1.0)))), 24.0) * 0.28 * l.x;
  // Light from below too, or the underside of the top lip looks like a gap.
  float fill = max(0.0, dot(d, normalize(vec3(0.35, -0.8, 0.6))));
  float light = (0.16 + 0.5 * key + 0.34 * fill + rim) * mix(0.72, 1.2, l.x) + shine;
  vec3 color = mix(vec3(light), vec3(1.0), line);
  gl_FragColor = vec4(mix(back, color, l.y), 1.0);
}`;
const REACH = 6;

// A solid lower face built from the tracker's 3D points. Drag or use the
// arrow keys to turn it. Depth is the tracker's estimate from one camera.
export function makeMesh(canvas, edges) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: false });
  if (!gl) return null;
  const distance = rings(triangles(edges), [...OUTER, ...INNER], REACH);
  const faces = triangles(edges).filter((face) =>
    face.every((id) => distance.has(id)),
  );
  const lips = new Set([...OUTER, ...INNER]);
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const buffer = (name, size) => {
    const id = gl.createBuffer(),
      place = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, id);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, 0, 0);
    return (data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, id);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    };
  };
  const setPoints = buffer("point", 3),
    setNormals = buffer("normal", 3);
  const look = new Float32Array(478 * 2);
  for (const [id, step] of distance)
    // Lips are brighter, and the outer edge fades into the panel.
    look.set([lips.has(id) ? 1 : 0, Math.min(1, (REACH - step) / 2.5)], id * 2);
  buffer("look", 2)(look);
  const loop = (ring) => ring.flatMap((id, i) => [id, ring[(i + 1) % 20]]);
  const lines = [...loop(OUTER), ...loop(INNER)];
  const indexes = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexes);
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array([...faces.flat(), ...lines]),
    gl.STATIC_DRAW,
  );
  const uniform = (name) => gl.getUniformLocation(program, name);
  const [turn, scale, back, line] = ["turn", "scale", "back", "line"].map(
    uniform,
  );
  gl.enable(gl.DEPTH_TEST);
  const color = getComputedStyle(canvas.parentElement)
    .backgroundColor.match(/[\d.]+/g)
    .slice(0, 3)
    .map((v) => v / 255);
  gl.clearColor(...color, 1);
  gl.uniform3fv(back, color);

  // It sways gently to show its depth until someone takes hold of it.
  let held = matchMedia("(prefers-reduced-motion: reduce)").matches,
    yaw = held ? 0.5 : 0,
    pitch = 0.08,
    points = null;
  const limit = (value, most) => Math.max(-most, Math.min(most, value));
  const rotate = (x, y) => {
    held = true;
    yaw = limit(yaw + x, 1.5);
    pitch = limit(pitch + y, 0.9);
  };
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove = (e) => {
    if (e.buttons) rotate(e.movementX * 0.01, e.movementY * 0.01);
  };
  canvas.ondblclick = () => {
    held = false;
    pitch = 0.08;
  };
  canvas.onkeydown = (e) => {
    const step = {
      ArrowLeft: [-0.15, 0],
      ArrowRight: [0.15, 0],
      ArrowUp: [0, -0.15],
      ArrowDown: [0, 0.15],
    }[e.key];
    if (!step) return;
    e.preventDefault();
    rotate(...step);
  };

  function clear() {
    points = null;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  function update(face, w, h, time) {
    const px = (id) => [face[id].x * w, face[id].y * h, face[id].z * w];
    const a = px(33),
      b = px(263);
    const eyes = Math.hypot(b[0] - a[0], b[1] - a[1]),
      angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [left, right] = [px(61), px(291)];
    const middle = left.map((v, k) => (v + right[k]) / 2);
    const next = new Float32Array(478 * 3);
    for (const id of distance.keys()) {
      const [x, y, z] = px(id).map((v, k) => (v - middle[k]) / eyes);
      // Level the head and mirror it, so it matches the video beside it.
      next.set(
        [
          -(x * Math.cos(angle) - y * Math.sin(angle)),
          -(x * Math.sin(angle) + y * Math.cos(angle)),
          -z,
        ],
        id * 3,
      );
    }
    if (points) for (let i = 0; i < next.length; i++)
      next[i] = points[i] + (next[i] - points[i]) * 0.6;
    points = next;
    if (!held) yaw = Math.sin(time / 1900) * 0.6;
    const density = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(canvas.clientWidth * density),
      H = Math.round(canvas.clientHeight * density);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const size = 1.42 * Math.min(1, W / H);
    gl.uniform2f(scale, (size * H) / W, size);
    gl.uniform2f(turn, yaw, pitch);
    setPoints(points);
    setNormals(normals(points, faces));
    gl.uniform1f(line, 0);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.drawElements(gl.TRIANGLES, faces.length * 3, gl.UNSIGNED_SHORT, 0);
    gl.uniform1f(line, 0.75);
    gl.drawElements(
      gl.LINES,
      lines.length,
      gl.UNSIGNED_SHORT,
      faces.length * 6,
    );
  }
  clear();
  return { update, clear };
}

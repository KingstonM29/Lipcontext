import { saveEyeMm } from "./settings.js";
import { cardScale, measure } from "./shapes.js";
import { createTracker } from "./tracker.js";

const $ = (id) => document.getElementById(id);
const video = document.querySelector("video");
const photo = $("photo").getContext("2d"),
  loupe = $("loupe").getContext("2d");
const say = (text) => ($("message").textContent = text);
const AIM =
  "Hold a blank 85.6 mm wide card flat against your forehead with its long side level. Sit at arm's length and look straight at the camera.";
// Card edges in camera pixels, keyed by the side they appear on screen.
let tracker,
  face,
  edges,
  placed = new Set(),
  eyeMm = null;

function show(marking) {
  video.hidden = marking;
  for (const id of ["photo", "left", "right", "loupe", "save", "retake"])
    $(id).hidden = !marking;
  $("capture").hidden = marking;
  if (!marking) $("result").textContent = "";
}

// The stage crops the camera to fill it, and mirrors it like a mirror.
function layout() {
  const { clientWidth: W, clientHeight: H } = $("stage");
  const { width: w, height: h } = photo.canvas;
  const fit = Math.max(W / w, H / h);
  return {
    toScreen: ([x, y]) => [W / 2 - (x - w / 2) * fit, H / 2 + (y - h / 2) * fit],
    toCamera: ([x, y]) => [w / 2 - (x - W / 2) / fit, h / 2 + (y - H / 2) / fit],
  };
}

function refresh(active) {
  const { toScreen } = layout();
  for (const id of ["left", "right"]) {
    const [x, y] = toScreen(edges[id]);
    $(id).style.left = x + "px";
    $(id).style.top = y + "px";
  }
  if (active) {
    const [x, y] = edges[active];
    loupe.setTransform(-1, 0, 0, 1, 240, 0);
    loupe.fillRect(0, 0, 240, 240);
    loupe.drawImage(photo.canvas, x - 15, y - 15, 30, 30, 0, 0, 240, 240);
    loupe.fillStyle = "#fff";
    loupe.fillRect(119, 0, 2, 240);
    loupe.fillStyle = "#000";
  }
  const { width, height } = photo.canvas;
  // The lines start at a guess. It only counts once both have been placed.
  eyeMm =
    placed.size === 2
      ? cardScale(face, width, height, edges.left, edges.right)
      : null;
  $("save").disabled = eyeMm === null;
  $("result").textContent = eyeMm
    ? `Eye centres ${eyeMm.toFixed(1)} mm apart`
    : placed.size === 2
      ? "Those edges do not fit a card"
      : "Place both lines";
}

function capture() {
  photo.canvas.width = video.videoWidth;
  photo.canvas.height = video.videoHeight;
  photo.drawImage(video, 0, 0);
  // Read the still picture, so the face and the card come from one moment.
  face = tracker.detectForVideo(photo.canvas, performance.now())
    .faceLandmarks[0];
  const { width: w, height: h } = photo.canvas;
  if (!face) return say("No face found. Keep your eyes uncovered and try again.");
  if (measure(face, w, h).turned)
    return say("Your head is turned. Look straight at the camera and try again.");
  const [a, b] = [33, 263].map((id) => [face[id].x * w, face[id].y * h]);
  const middle = (a[0] + b[0]) / 2,
    reach = Math.abs(b[0] - a[0]) * 0.48,
    top = Math.max(20, (a[1] + b[1]) / 2 - reach * 1.5);
  edges = { left: [middle + reach, top], right: [middle - reach, top] };
  placed = new Set();
  show(true);
  refresh("left");
  say("Drag each line onto a short edge of the card. Use the close-up to line it up exactly.");
}

for (const id of ["left", "right"]) {
  $(id).onpointerdown = (e) => {
    $(id).setPointerCapture(e.pointerId);
    refresh(id);
  };
  $(id).onpointermove = (e) => {
    if (!$(id).hasPointerCapture(e.pointerId)) return;
    const box = $("stage").getBoundingClientRect();
    edges[id] = layout().toCamera([e.clientX - box.left, e.clientY - box.top]);
    placed.add(id);
    refresh(id);
  };
  $(id).onfocus = () => edges && refresh(id);
  $(id).onkeydown = (e) => {
    // Left on screen is right in the mirrored picture.
    const step = {
      ArrowLeft: [1, 0],
      ArrowRight: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!step) return;
    e.preventDefault();
    edges[id] = edges[id].map((v, i) => v + step[i] * (e.shiftKey ? 10 : 0.5));
    placed.add(id);
    refresh(id);
  };
}
$("capture").onclick = capture;
$("retake").onclick = () => {
  show(false);
  say(AIM);
};
$("save").onclick = async () => {
  try {
    await saveEyeMm(eyeMm);
    show(false);
    say(
      `Saved. Your eye centres are ${eyeMm.toFixed(1)} mm apart. You can check that with a ruler and a mirror.`,
    );
  } catch (e) {
    say("Not saved. " + (e.message || e));
  }
};
addEventListener("resize", () => !$("photo").hidden && refresh());
addEventListener("pagehide", () =>
  video.srcObject?.getTracks().forEach((track) => track.stop()),
);

try {
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: "user",
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
    audio: false,
  });
  await video.play();
  tracker = await createTracker();
  $("capture").disabled = false;
  say(AIM);
} catch (e) {
  console.error(e);
  say(
    e.name === "NotAllowedError"
      ? "Allow Camera for Lipcontext in System Settings, then reopen this page."
      : "Could not start the camera. Close other camera apps, then reopen this page.",
  );
}

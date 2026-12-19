import { frameTime } from "./speech.js";
import { draw, makeCropper } from "./mouth.js";
import { phrases } from "./phrases.js";
import { nextPhrase, problem, rate, trim } from "./practice-take.js";
import { createTracker } from "./tracker.js";

const $ = (id) => document.getElementById(id);
const bridge = window.webkit?.messageHandlers?.practice;
const video = document.querySelector("video");
const ctx = document.querySelector("canvas").getContext("2d");
const say = (text) => ($("message").textContent = text);
let clips = [],
  skipped = new Set(),
  phrase,
  // "off", "ready", "recording", "review" or "saving"
  mode = "off",
  session = 0,
  tracker,
  crop,
  frames = [],
  take = null,
  recent = [];

function show(next) {
  mode = next;
  const review = mode === "review" || mode === "saving";
  document.body.classList.toggle("recording", mode === "recording");
  $("record").hidden = review;
  $("record").disabled = mode === "off";
  $("record").textContent = mode === "recording" ? "Stop" : "Record";
  for (const id of ["keep", "redo"]) {
    $(id).hidden = !review;
    $(id).disabled = mode === "saving";
  }
  $("skip").disabled = mode !== "ready" && mode !== "review";
  $("delete").disabled =
    !clips.length || mode === "saving" || mode === "recording";
}

function choose() {
  // Skipped phrases come back once every other phrase has a recording.
  const waiting = [...skipped].map((id) => ({ id }));
  phrase = nextPhrase([...clips, ...waiting]);
  const done = new Set(clips.map((clip) => clip.id.split("-")[0])).size;
  $("phrase").textContent = phrase.text;
  $("count").textContent = `${done} of ${phrases.length}`;
  $("progress").value = done;
  return done;
}

function ready(text) {
  take = null;
  frames = [];
  show("ready");
  say(text ?? "Press Space to record, then Space again to stop.");
}

function record() {
  if (!active()) return say("The camera is off. Reopen Practice to continue.");
  frames = [];
  show("recording");
  say("Mouth the phrase, then press Space.");
}

function finish() {
  const trouble = problem(frames);
  if (trouble) return ready(trouble);
  take = trim(frames);
  show("review");
  say("Press Return to keep it, or Space to redo.");
}

async function keep() {
  const start = take[0].time;
  const clip = {
    id: `${phrase.id}-${Date.now()}`,
    text: phrase.text,
    group: phrase.group,
    times: take.map((frame) => Math.round(frame.time - start)),
    recorded: new Date().toISOString(),
    fps: Math.round(rate(take) * 10) / 10,
  };
  show("saving");
  try {
    const pixels = await encode(take.map((frame) => frame.pixels));
    await bridge.postMessage({ kind: "save", clip, pixels });
  } catch (e) {
    show("review");
    say("Not saved. " + (e.message || e) + " Press Return to try again.");
    return;
  }
  clips.push({ id: clip.id });
  const done = choose();
  if (active())
    ready(
      done === phrases.length
        ? "All 100 phrases recorded. You can stop here, or keep going for a second round."
        : "Saved.",
    );
  else show("off");
}

const encode = (parts) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob(parts));
  });

const active = () => !!video.srcObject;
function stop() {
  session++;
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  draw(ctx, null);
  $("guide").hidden = true;
  $("state").textContent = "Camera off";
  frames = [];
  // A take waiting for Keep survives; an unfinished one does not.
  if (mode !== "saving" && mode !== "review") show("off");
}

function tick(id) {
  video.requestVideoFrameCallback((_, meta) => {
    if (id !== session) return;
    try {
      const time = frameTime(meta);
      const face = tracker.detectForVideo(video, performance.now())
        .faceLandmarks[0];
      draw(ctx, face);
      const frame = face && crop(video, face, time);
      $("guide").hidden = !!frame;
      recent.push({ time });
      while (time - recent[0].time > 1500) recent.shift();
      const fps = recent.length > 10 ? Math.round(rate(recent)) : null;
      $("state").textContent =
        mode === "recording"
          ? "Recording"
          : mode !== "ready"
            ? "Recorded"
            : fps && fps < 25
              ? `${fps} fps · add more light`
              : fps
                ? `Ready · ${fps} fps`
                : "Ready";
      if (mode === "recording") {
        if (frame) frames.push(frame);
        if (frames.length && time - frames[0].time > 15000) finish();
      }
      tick(id);
    } catch (e) {
      console.error(e);
      stop();
      say("Tracking stopped. Reopen Practice to try again.");
    }
  });
}

async function start() {
  const id = ++session;
  $("state").textContent = "Starting…";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 960 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });
    if (id !== session) return stream.getTracks().forEach((t) => t.stop());
    video.srcObject = stream;
    stream.getVideoTracks()[0].onended = () => {
      if (id !== session) return;
      stop();
      say("The camera stopped. Reopen Practice to continue.");
    };
    await video.play();
    tracker ??= await createTracker();
    if (id !== session) return;
    ctx.canvas.width = video.videoWidth;
    ctx.canvas.height = video.videoHeight;
    crop = makeCropper();
    recent = [];
    if (mode === "off") ready();
    tick(id);
  } catch (e) {
    if (id !== session) return;
    console.error(e);
    stop();
    say(
      e.name === "NotAllowedError"
        ? "Allow Camera for Lipcontext in System Settings, then reopen Practice."
        : "Could not start the camera. Close other camera apps, then reopen Practice.",
    );
  }
}

$("record").onclick = () => (mode === "recording" ? finish() : record());
$("keep").onclick = keep;
$("redo").onclick = record;
$("skip").onclick = () => {
  skipped.add(phrase.id);
  const left = phrases.filter(
    (p) => !skipped.has(p.id) && !clips.some((c) => c.id.startsWith(p.id)),
  );
  if (!left.length) skipped.clear();
  choose();
  if (active()) ready();
  else show("off");
};

let armed;
function disarm() {
  clearTimeout(armed);
  armed = null;
  $("delete").textContent = "Delete all";
}
$("delete").onclick = async () => {
  if (!armed) {
    const n = clips.length;
    $("delete").textContent =
      `Delete ${n} ${n === 1 ? "clip" : "clips"}? Click again`;
    armed = setTimeout(disarm, 4000);
    return;
  }
  disarm();
  try {
    await bridge.postMessage({ kind: "deleteAll" });
    clips = [];
    skipped.clear();
    choose();
    if (active()) ready("All practice clips deleted.");
    else {
      show("off");
      say("All practice clips deleted.");
    }
  } catch (e) {
    say("Not deleted. " + (e.message || e));
  }
};

addEventListener("keydown", (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  // Leave Skip, Delete all and links to the browser when they have focus.
  if (event.target.closest?.("a, #skip, #delete, #redo")) return;
  if (event.code === "Space") {
    event.preventDefault();
    if (mode === "recording") finish();
    else if (mode === "ready" || (mode === "review" && active())) record();
  } else if (event.key === "Enter" && mode === "review") {
    event.preventDefault();
    keep();
  }
});
// A mouse click leaves focus on the button, where Space would press it again.
addEventListener("click", (event) => {
  if (event.detail) event.target.closest("button")?.blur();
});
addEventListener("pagehide", stop);

if (!bridge) {
  $("phrase").textContent = "Open the Mac app to practice.";
  $("state").textContent = "Camera off";
  say("Practice saves clips on your Mac, so it needs the Lipcontext app.");
} else {
  try {
    clips = await bridge.postMessage({ kind: "list" });
    choose();
    document.addEventListener("visibilitychange", () =>
      document.hidden ? stop() : start(),
    );
    start();
  } catch (e) {
    $("state").textContent = "Camera off";
    say("Could not open your practice clips. " + (e.message || e));
  }
}

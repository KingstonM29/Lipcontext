import { dictation, post } from "./dictation.js";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { captions } from "./captions.js";
import { makeCropper, draw } from "./mouth.js";
import { Segmenter, resample } from "./speech.js";

const typing = dictation(post);
let phrase;
const $ = (id) => document.getElementById(id);
const transcript = captions(
  $("context"),
  $("contextState"),
  $("final"),
  $("draft"),
  $("paper"),
);
const video = document.querySelector("video");
const ctx = document.querySelector("canvas").getContext("2d");
const segment = new Segmenter();
const reader = new Worker(new URL("./reader.worker.js", import.meta.url), {
  type: "module",
});
let tracker,
  ready = false,
  failed = false,
  active = false,
  session = 0,
  crop,
  lastSeen;
let current = null,
  queue = [],
  version = 0;
const say = (text) => ($("message").textContent = text);
const state = (text) => ($("state").textContent = text);
function send() {
  if (current || !queue.length) return;
  current = queue.shift();
  reader.postMessage(
    { pixels: current.pixels, context: $("context").checked },
    [current.pixels.buffer],
  );
}
function submit(job) {
  if (!job?.frames) {
    if (job?.final && phrase) typing.finish(phrase, "", false);
    return;
  }
  // Never hold a stale draft behind a newer draft or final transcript.
  queue = queue.filter((item) => item.final);
  if (queue.length >= 3) {
    stop(false);
    say("Decoder fell behind. Camera stopped. Try shorter phrases.");
    return;
  }
  queue.push({
    pixels: resample(job.frames),
    version,
    final: job.final,
    phrase,
  });
  send();
}
function flush() {
  if (segment.active) submit({ frames: segment.finish(), final: true });
  else segment.finish();
}
function fail(message) {
  if (window.lipcontextCheck) post("error", { text: message });
  failed = true;
  stop(false);
  queue = [];
  $("toggle").disabled = true;
  state("Unavailable");
  say(message);
}
reader.onerror = () =>
  fail("Decoder unavailable. Run npm run models and reopen Lipcontext.");
reader.onmessage = ({ data }) => {
  if (data.error) {
    console.error(data.error);
    fail("Could not run the sentence model. Run npm run models and reload.");
    return;
  }
  if (data.ready) {
    ready = true;
    if (window.lipcontextCheck) {
      checkTracker()
        .then(() =>
          reader.postMessage({
            pixels: new Uint8Array(25 * 88 * 88),
            context: true,
          }),
        )
        .catch((e) => post("error", { text: String(e) }));
      return;
    }
    if (active && tracker) post("ready");
    if (active) say("Mouth a short sentence. Pause between phrases.");
    return;
  }
  if (window.lipcontextCheck) {
    const key = typing.begin();
    transcript.render(
      {
        text: "in the dark cave a pat flew past me",
        slots: [{ index: 5, options: [{ word: "bat", gap: 0.4 }] }],
      },
      true,
      (text, list) => {
        typing.finish(key, text, list);
        post(text.includes("bat") ? "checked" : "error", { text });
      },
    );
    return;
  }
  const job = current;
  current = null;
  if (job.version === version) {
    const text = data.text;
    $("speed").textContent = (data.ms / 1000).toFixed(1) + " s decode";
    transcript.render(
      data,
      job.final,
      job.final ? (text, list) => typing.finish(job.phrase, text, list) : null,
    );
    if (job.final) {
      if (!text && active) say("No words detected. Try facing the light.");
      else if (active)
        say("Green text is provisional. Pause to finish a line.");
    }
  }
  send();
  if (!active && !current && !failed) state("Camera off");
};
reader.postMessage({ init: true });

function stop(finish = true) {
  active = false;
  post("stop");
  typing.clear();
  session++;
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  draw(ctx, null);
  $("guide").hidden = true;
  if (finish) flush();
  else segment.finish();
  state(current ? "Finishing…" : "Camera off");
  $("toggle").textContent = "Start camera";
  if (!failed) say("Camera off. Captions stay here until you clear or reload.");
}
function tick(id) {
  video.requestVideoFrameCallback((_, meta) => {
    if (!active || id !== session) return;
    try {
      const t = performance.now();
      const time = meta.mediaTime * 1000;
      const face = tracker.detectForVideo(video, t).faceLandmarks[0];
      draw(ctx, $("lines").checked ? face : null);
      const frame = face && crop(video, face, time);
      $("guide").hidden = !!frame;
      if (time - lastSeen > 320 && lastSeen !== 0) {
        flush();
        crop = makeCropper();
        lastSeen = 0;
      }
      if (!frame) state("Find your face");
      else {
        lastSeen = time;
        if (ready) {
          const wasActive = segment.active;
          const job = segment.push(frame);
          if (!wasActive && segment.active) phrase = typing.begin();
          submit(job);
          if (active)
            state(
              segment.active ? "Reading lips" : current ? "Decoding…" : "Ready",
            );
        } else state("Loading model…");
      }
      if (active) tick(id);
    } catch (e) {
      console.error(e);
      stop(false);
      say("Tracking stopped. Restart the camera in a recent Chrome browser.");
    }
  });
}
async function createTracker() {
  return FaceLandmarker.createFromOptions(
    await FilesetResolver.forVisionTasks("/wasm"),
    {
      baseOptions: { modelAssetPath: "/models/face.task" },
      runningMode: "VIDEO",
      numFaces: 1,
    },
  );
}
async function checkTracker() {
  if (!video.requestVideoFrameCallback)
    throw Error("Camera frame callbacks unavailable");
  const check = await createTracker();
  const canvas = document.createElement("canvas");
  canvas.getContext("2d").fillRect(0, 0, 300, 150);
  check.detectForVideo(canvas, performance.now());
  check.close();
}
async function start() {
  const id = ++session;
  active = true;
  $("toggle").textContent = "Stop camera";
  state("Allow camera");
  say("Allow video access to start. No microphone needed.");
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
      if (id === session) stop();
    };
    await video.play();
    if (id !== session) return;
    state("Loading tracker…");
    tracker ??= await createTracker();
    if (id !== session) return;
    ctx.canvas.width = video.videoWidth;
    ctx.canvas.height = video.videoHeight;
    crop = makeCropper();
    lastSeen = 0;
    say(
      ready
        ? "Mouth a short sentence. Pause between phrases."
        : "Starting local English model…",
    );
    if (ready) post("ready");
    tick(id);
  } catch (e) {
    if (id !== session) return;
    console.error(e);
    stop(false);
    say(
      e.name === "NotAllowedError"
        ? "Allow camera access in your browser and macOS settings, then start again."
        : "Check your camera and local models, then start again in Chrome.",
    );
  }
}
$("toggle").onclick = () => (active ? stop() : start());
$("clear").onclick = () => {
  version++;
  queue = [];
  segment.finish();
  transcript.clear();
  typing.clear();
  $("speed").textContent = "";
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("paper").textContent.trim());
    $("copy").textContent = "Copied";
    setTimeout(() => ($("copy").textContent = "Copy"), 1200);
  } catch {
    say("Select the text and press ⌘C to copy.");
  }
};
window.addEventListener("pagehide", () => stop(false));
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active) stop();
});
if (!window.lipcontextCheck) start();

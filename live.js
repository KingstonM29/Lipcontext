import { dictation, post } from "./dictation.js";
import { flarePanel } from "./flare.js";
import { learningPanel } from "./learning.js";
import { captions } from "./captions.js";
import { makeAnswers } from "./answers-panel.js";
import { PalmSign, Pointer, reachOf, ThumbSigns } from "./hand.js";
import { handPanel } from "./hand-panel.js";
import { claudePanel } from "./claude-panel.js";
import { createHandTracker } from "./hand-tracker.js";
import { headPose, HeadSigns } from "./head.js";
import { makeReview } from "./review.js";
import { makeFixer } from "./fix.js";
import { makeCropper } from "./mouth.js";
import { rate } from "./practice-take.js";
import { frameTime, Segmenter, resample } from "./speech.js";
import { loadEyeMm, loadPhrases, loadProfile, saveProfile } from "./settings.js";
import { createTracker, MESH_EDGES } from "./tracker.js";
import { makeView } from "./view.js";

const typing = dictation(post);
let phrase;
const $ = (id) => document.getElementById(id);
const flare = flarePanel($("flare"), $("flareState"));
const learning = learningPanel(
  $("learn"),
  $("learnState"),
  $("forget"),
  $("context"),
);
const transcript = captions(
  $("context"),
  $("contextState"),
  $("final"),
  $("draft"),
  $("paper"),
  makeFixer($("fix")),
  learning,
);
const pointer = new Pointer();
// Reads a finished phrase again, now that its start is known.
let reread = { turn: 0 };
function starting(id, starts) {
  return new Promise((done) => {
    reread = { turn: reread.turn + 1, done };
    reader.postMessage({ id, starts, turn: reread.turn });
  });
}
const review = makeReview({
  panel: makeAnswers($("answers")),
  captions: transcript,
  enabled: () => $("signs").checked,
  hands: () => hands,
  fix: typing.fix,
  starting,
  drop,
  say,
  pose: headPose,
  head: new HeadSigns(),
  thumbs: new ThumbSigns(),
  pointer,
  draw: (hand, at) =>
    view.hand(hand, at || {}, video.videoWidth, video.videoHeight),
});
$("answers").onpointermove = review.touch;
const claude = claudePanel($, {
  captions: transcript,
  review,
  fix: typing.fix,
  say,
});
const palm = new PalmSign();
let glanced = -Infinity;
// An open palm held up starts a command.
function palmHeld(time, aspect) {
  if (!claude.on || claude.mode || !$("signs").checked || !hands) return false;
  if (time - glanced < 160) return false;
  glanced = time;
  return palm.push({ time, hand: hands.detect(video, time), aspect });
}
const saveSigns = () =>
  saveProfile("signs", {
    on: $("signs").checked,
    hand: handCal.profile,
  }).catch(console.warn);
const handCal = handPanel($, {
  pointer,
  save: saveSigns,
  say,
  begin() {
    review.clear();
    claude.cancel();
  },
});
loadProfile("signs")
  .then((saved) => {
    if (!saved) return;
    $("signs").checked = saved.on;
    handCal.restore(saved.hand);
  })
  .catch(console.warn);
$("signs").onchange = saveSigns;
const video = document.querySelector("video");
const ctx = $("overlay").getContext("2d");
const view = makeView($("stage"), [$("lens"), $("tracing")], ctx, MESH_EDGES);
loadEyeMm().then((eyeMm) => eyeMm && view.calibrate(eyeMm));
let recent = [];
const segment = new Segmenter();
const reader = new Worker(new URL("./reader.worker.js", import.meta.url), {
  type: "module",
});
let tracker,
  hands,
  ready = false,
  failed = false,
  active = false,
  resume = false, // The camera stopped only because the window was covered.
  session = 0,
  crop,
  lastSeen;
let current = null,
  queue = [],
  version = 0,
  junk = [0, 0]; // Phrases after the first number, up to the second
function say(text) {
  $("message").textContent = text;
}
const state = (text) => ($("state").textContent = text);
function send() {
  if (current || !queue.length) return;
  current = queue.shift();
  current.started = performance.now();
  if (current.final && $("context").checked)
    current.second = flare.read(current.pixels);
  reader.postMessage(
    {
      pixels: current.pixels,
      motion: current.motion,
      combine: !!current.second,
      final: current.final,
      id: current.phrase,
      context: $("context").checked,
    },
    [current.pixels.buffer],
  );
}
function submit(job) {
  if (!job?.frames) {
    if (job?.final && phrase) {
      typing.finish(phrase, "", false);
      if (claude.takes(phrase)) claude.cancel("No words seen. Try again.");
    }
    return;
  }
  // Never hold a stale draft behind a newer draft or final transcript.
  queue = queue.filter((item) => item.final);
  if (queue.length >= 3) {
    stop(false);
    say("Decoder fell behind. Camera stopped. Try shorter phrases.");
    return;
  }
  const motion = job.final && learning.enabled ? [] : undefined;
  queue.push({
    pixels: resample(job.frames, motion),
    motion,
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
const isJunk = (job) => job.phrase > junk[0] && job.phrase <= junk[1];
// A nod or shake moves the mouth too. Forget whatever was read since the
// caption it was about.
function drop(key) {
  segment.finish();
  junk = [key, phrase];
  for (let id = key + 1; id <= phrase; id++) typing.finish(id, "", false);
  queue = queue.filter((job) => !isJunk(job));
  transcript.render({ text: "" }, false);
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
reader.onmessage = async ({ data }) => {
  if (data.again) {
    if (data.again === reread.turn) reread.done(data.readings);
    return;
  }
  if (data.error) {
    console.error(data.error);
    fail("Could not run the sentence model. Run npm run models and reload.");
    return;
  }
  if (data.ready) {
    ready = true;
    loadPhrases().then((phrases) => reader.postMessage({ phrases }));
    if (window.lipcontextCheck) {
      if (!data.sentence) {
        fail("Sentence reader unavailable. Run npm run models.");
        return;
      }
      Promise.all([checkTracker(), flare.check()])
        .then(() =>
          reader.postMessage({
            pixels: new Uint8Array(75 * 88 * 88),
            context: true,
            final: true,
            check: true,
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
        const { ms, threads } = data;
        post(text.includes("bat") ? "checked" : "error", { text, ms, threads });
      },
    );
    return;
  }
  const job = current;
  data = await flare.finish(data, job.second);
  current = null;
  if (claude.takes(job.phrase)) {
    if (!job.final) claude.draft(data.text);
    else {
      typing.finish(job.phrase, "", false);
      claude.command(data, job.phrase);
    }
  } else if (job.version === version && !isJunk(job)) {
    if (job.final) data = review.next(data);
    const text = data.text;
    $("speed").textContent =
      (data.combined ? "FLARE + Auto · " : "") +
      ((performance.now() - job.started) / 1000).toFixed(1) +
      " s decode";
    transcript.render(
      data,
      job.final,
      job.final ? (text, list) => typing.finish(job.phrase, text, list) : null,
    );
    if (job.final) {
      if (text) {
        const line = transcript.latest();
        review.caption(line, data, job.phrase);
        claude.caption(line, data, job.phrase);
      }
      if (!text && active) say("No words detected. Try facing the light.");
      else if (active)
        say(
          $("signs").checked
            ? "Wrong? Shake your head, then type how it starts. Right? Carry on."
            : "Grey text is provisional. Pause to finish a line.",
        );
    }
  }
  send();
  if (!active && !current && !failed) state("Camera off");
};
reader.postMessage({ init: true });

function stop(finish = true) {
  active = resume = false;
  post("stop", { failed });
  review.clear();
  handCal.ready(false);
  claude.cancel();
  typing.clear();
  session++;
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  view.clear();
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
      const time = frameTime(meta);
      const result = tracker.detectForVideo(video, t);
      const face = result.faceLandmarks[0];
      const frame = face && crop(video, face, time);
      recent.push({ time });
      while (time - recent[0].time > 1500) recent.shift();
      const fps = recent.length > 10 ? Math.round(rate(recent)) : null;
      const { videoWidth: w, videoHeight: h } = video;
      const aspect = w / h;
      if (document.body.classList.contains("dictating")) handCal.cancel();
      // Hands need more of the picture than the face alone.
      const area = handCal.active
        ? { left: 0, top: 0, width: 1, height: 1 }
        : review.isOpen
          ? reachOf(aspect, handCal.profile?.area)
          : null;
      $("stage").classList.toggle("handy", !!area);
      const calibrating = view.update(face, frame, time, fps, {
        expressions: result.faceBlendshapes?.[0]?.categories,
        video,
        // Lines over the menu are for the hand only.
        outline: $("lines").checked && !review.isOpen,
        guides: $("guides").checked && !area,
        area,
      });
      $("guide").hidden = !!frame || !!area;
      if (time - lastSeen > 320 && lastSeen !== 0) {
        flush();
        crop = makeCropper();
        lastSeen = 0;
      }
      if (calibrating) {
        if (segment.active) flush();
        else segment.finish();
        state("Calibrating…");
        handCal.cancel();
        review.clear();
      } else if (handCal.active) {
        if (segment.active) flush();
        else segment.finish();
        state("Calibrating hand…");
        const hand = hands.detect(video, time);
        view.hand(hand, handCal.push({ time, hand, aspect }), w, h);
      } else if (
        review.frame({
          video,
          face,
          time,
          aspect,
          area: view.area(w, h),
          speaking: segment.active,
        })
      ) {
        segment.finish();
        state("Lip reading paused");
      } else if (claude.frame(time)) {
        segment.finish();
        state("Asking Claude…");
      } else if (palmHeld(time, aspect)) {
        flush();
        claude.arm();
      } else if (!frame) state("Find your face");
      else {
        lastSeen = time;
        if (ready) {
          const wasActive = segment.active;
          const job = segment.push(frame);
          if (!wasActive && segment.active) {
            phrase = typing.begin();
            claude.begin(phrase);
          }
          submit(job);
          if (active)
            state(
              claude.mode === "armed"
                ? "Mouth a command"
                : segment.active ? "Reading lips" : current ? "Decoding…" : "Ready",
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
async function checkTracker() {
  if (!video.requestVideoFrameCallback)
    throw Error("Camera frame callbacks unavailable");
  const check = await createTracker(true);
  const canvas = document.createElement("canvas");
  canvas.getContext("2d").fillRect(0, 0, 300, 150);
  check.detectForVideo(canvas, performance.now());
  check.close();
  const hand = await createHandTracker();
  hand.detect(canvas, performance.now());
  hand.close();
}
async function start() {
  const id = ++session;
  resume = false;
  active = true;
  post("camera");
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
    // Loading a model can hold up the page, so load both before reading lips.
    // Captions and head signs work without the hand model.
    [tracker, hands] = await Promise.all([
      tracker ?? createTracker(true),
      hands ??
        createHandTracker().catch((e) => {
          console.warn("Hand controls unavailable", e);
          return null;
        }),
    ]);
    if (id !== session) return;
    // Twice the camera size keeps the guides sharp when the face is enlarged.
    ctx.canvas.width = video.videoWidth * 2;
    ctx.canvas.height = video.videoHeight * 2;
    recent = [];
    crop = makeCropper();
    lastSeen = 0;
    say(
      ready
        ? "Mouth a short sentence. Pause between phrases."
        : "Starting local English model…",
    );
    if (ready) post("ready");
    handCal.ready(!!hands);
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
  claude.cancel();
  review.clear();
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
// Type at cursor turns the camera on if it is off.
window.addEventListener("lipcontext-start", () => {
  if (!active && !failed) start();
});
window.addEventListener("pagehide", () => stop(false));
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active) {
    stop();
    resume = true;
    say("Camera paused because this window was covered.");
  } else if (!document.hidden && resume) start();
});
if (!window.lipcontextCheck) start();

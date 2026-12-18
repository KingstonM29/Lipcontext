import { features, compare, rank } from "./engine.js";
const $ = (id) => document.getElementById(id);
const video = document.querySelector("video");
const samples = Object.create(null);
let tracker,
  busy = false;
function refresh() {
  const words = Object.keys(samples);
  $("list").textContent =
    words.map((w) => w + " × " + samples[w].length).join(" · ") ||
    "No examples yet";
  for (const b of document.querySelectorAll("button,input,textarea"))
    b.disabled = busy;
  $("teach").disabled = busy || !video.srcObject;
  $("guess").disabled = $("teach").disabled || words.length < 2;
  $("camera").textContent = video.srcObject ? "Stop camera" : "Start camera";
}
function reset() {
  $("result").textContent = "";
  $("choices").replaceChildren();
  $("status").textContent = "";
}
function action(id, fn) {
  $(id).onclick = async () => {
    reset();
    busy = true;
    refresh();
    try {
      await fn();
    } catch (e) {
      $("status").textContent = e.message;
    } finally {
      busy = false;
      refresh();
    }
  };
}
function stop() {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  $("hint").textContent = "Camera off";
}
window.addEventListener("pagehide", stop);
action("camera", async () => {
  if (video.srcObject) return stop();
  $("status").textContent = "Preparing face tracker…";
  const { FaceLandmarker, FilesetResolver } = await import(
    "@mediapipe/tasks-vision"
  );
  tracker ??= await FaceLandmarker.createFromOptions(
    await FilesetResolver.forVisionTasks("/wasm"),
    {
      baseOptions: { modelAssetPath: "/models/face.task" },
      runningMode: "VIDEO",
      numFaces: 1,
    },
  );
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: true,
    audio: false,
  });
  await video.play();
  $("hint").textContent = "Ready";
  $("status").textContent = "Record at least two different words.";
});
async function record() {
  const clip = [];
  $("hint").textContent = "Get ready…";
  await new Promise((resolve) => setTimeout(resolve, 850));
  const start = performance.now();
  let last = -1;
  try {
    while (performance.now() - start < 2000) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      $("hint").textContent =
        "Mouth now · " +
        Math.max(0, (2000 - now + start) / 1000).toFixed(1) +
        "s";
      if (video.currentTime === last || video.readyState < 2) continue;
      last = video.currentTime;
      const face = tracker.detectForVideo(video, now).faceLandmarks[0];
      if (face) clip.push(features(face));
    }
    if (clip.length < 10)
      throw Error("Too few face frames. Check lighting and try again.");
    const opening = clip.map((f) => f[1]);
    if (Math.max(...opening) - Math.min(...opening) < 0.025)
      throw Error("Too little mouth movement. Try again.");
    return clip;
  } finally {
    $("hint").textContent = "Ready";
  }
}
action("teach", async () => {
  const word = $("word").value.toLowerCase().trim();
  if (!/^[a-z]+$/.test(word)) throw Error("Enter one English word.");
  const clip = await record();
  (samples[word] ??= []).push(clip);
  $("status").textContent =
    "Saved “" + word + "”. Change the word or record another example.";
});
action("clear", () => {
  for (const word in samples) delete samples[word];
});
$("sentence").oninput = reset;
async function read(demo) {
  const sentence = $("sentence").value;
  if (sentence.split("_").length !== 2 || /\[mask\]/i.test(sentence))
    throw Error("Use exactly one _ as the blank.");
  const matches = demo
    ? ["bat", "pat", "mat"].map((word) => ({ word, gap: 0 }))
    : compare(await record(), samples);
  $("status").textContent = "Checking context locally…";
  let ranked = matches;
  let note = demo
    ? "Text demo · equal motion scores"
    : "Motion + context · closest motion: " + matches[0].word;
  try {
    const { predict } = await import("./language.js");
    ranked = rank(
      matches,
      await predict(
        sentence,
        matches.map((m) => m.word),
      ),
    );
  } catch (e) {
    if (demo) throw e;
    note = "Motion only. " + e.message;
  }
  $("status").textContent = note;
  const choose = (word) => {
    $("result").textContent = sentence.replace("_", word);
  };
  choose(ranked[0].word);
  for (const { word } of ranked) {
    const button = document.createElement("button");
    button.textContent = word;
    button.onclick = () => choose(word);
    $("choices").append(button);
  }
}
action("demo", () => read(true));
action("guess", () => read(false));
refresh();

import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

// Runs on the page's own thread beside the face tracker. The GPU takes about
// 5 ms a frame. The CPU takes 25 to 40 ms, which drops camera frames.
export async function createHandTracker() {
  const hands = await HandLandmarker.createFromOptions(
    await FilesetResolver.forVisionTasks("/wasm"),
    {
      baseOptions: { modelAssetPath: "/models/hand.task", delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 1,
    },
  );
  // The first call prepares the GPU: up to 4 s once per Mac, then about 0.2 s.
  const blank = document.createElement("canvas");
  blank.getContext("2d").fillRect(0, 0, 300, 150);
  hands.detectForVideo(blank, 0);
  let clock = 0,
    seen,
    hand = null;
  return {
    detect(video, time) {
      if (time === seen) return hand;
      seen = time;
      // MediaPipe stops for good if time stands still or runs backwards.
      clock = Math.max(clock + 1, time);
      // The handedness score only says left or right, so it is not checked.
      hand = hands.detectForVideo(video, clock).landmarks[0] ?? null;
      return hand;
    },
    close: () => hands.close(),
  };
}

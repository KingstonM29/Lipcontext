import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

export async function createTracker() {
  return FaceLandmarker.createFromOptions(
    await FilesetResolver.forVisionTasks("/wasm"),
    {
      baseOptions: { modelAssetPath: "/models/face.task" },
      runningMode: "VIDEO",
      numFaces: 1,
    },
  );
}

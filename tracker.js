import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

export async function createTracker(expressions = false) {
  return FaceLandmarker.createFromOptions(
    await FilesetResolver.forVisionTasks("/wasm"),
    {
      baseOptions: { modelAssetPath: "/models/face.task" },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: expressions,
    },
  );
}

export const MESH_EDGES = FaceLandmarker.FACE_LANDMARKS_TESSELATION;

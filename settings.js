import { plausibleEyes } from "./shapes.js";

// The Mac app keeps the calibration, because its local address changes on
// each launch. The browser version can use its own storage.
const bridge = window.webkit?.messageHandlers?.settings;
const KEY = "lipcontext-eye-mm";

export async function loadEyeMm() {
  try {
    const value = bridge
      ? await bridge.postMessage({ kind: "get" })
      : Number(localStorage.getItem(KEY));
    return plausibleEyes(value) ? value : null;
  } catch (e) {
    console.warn("Calibration unavailable", e);
    return null;
  }
}

export async function saveEyeMm(eyeMm) {
  if (bridge) await bridge.postMessage({ kind: "set", eyeMm });
  else localStorage.setItem(KEY, String(eyeMm));
}

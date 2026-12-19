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

// Saved phrases are personal, so they stay on this Mac and out of the repo.
const PHRASES = "lipcontext-phrases";
export async function loadPhrases() {
  try {
    const list = bridge
      ? await bridge.postMessage({ kind: "getPhrases" })
      : JSON.parse(localStorage.getItem(PHRASES) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch (e) {
    console.warn("Phrases unavailable", e);
    return [];
  }
}
export async function savePhrases(phrases) {
  if (bridge) await bridge.postMessage({ kind: "setPhrases", phrases });
  else localStorage.setItem(PHRASES, JSON.stringify(phrases));
}

// Use the Mac settings bridge across changes to the app's loopback port.
export async function loadProfile(name) {
  const value = bridge
    ? await bridge.postMessage({ kind: "readProfile", name })
    : localStorage.getItem("lipcontext-" + name);
  return value ? JSON.parse(value) : null;
}

export async function saveProfile(name, profile) {
  const value = profile == null ? "" : JSON.stringify(profile);
  if (bridge) await bridge.postMessage({ kind: "writeProfile", name, value });
  else if (value) localStorage.setItem("lipcontext-" + name, value);
  else localStorage.removeItem("lipcontext-" + name);
}

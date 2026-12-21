import { combine } from "./consensus.js";

export function encodeVideo(pixels) {
  let raw = "";
  for (let at = 0; at < pixels.length; at += 16384)
    raw += String.fromCharCode(...pixels.subarray(at, at + 16384));
  return btoa(raw);
}

export function flarePanel(toggle, status) {
  const bridge = window.webkit?.messageHandlers?.flare;
  let ready = false;
  function fallback() {
    ready = false;
    toggle.checked = false;
    status.textContent = "Using Auto-AVSR · FLARE unavailable";
  }
  async function warmup() {
    if (!toggle.checked) {
      ready = false;
      status.textContent = "Auto-AVSR";
      return;
    }
    toggle.disabled = true;
    status.textContent = "Loading FLARE · Auto-AVSR available";
    try {
      await bridge.postMessage("ready");
      ready = true;
      status.textContent = "Two models · Final captions";
    } catch {
      fallback();
    } finally {
      toggle.disabled = false;
    }
  }
  toggle.onchange = () => {
    if (!toggle.checked) ready = false;
    bridge
      .postMessage(toggle.checked ? "enable" : "disable")
      .then(warmup)
      .catch(fallback);
  };
  if (bridge && !window.lipcontextCheck) {
    bridge
      .postMessage("available")
      .then(async (installed) => {
        if (installed) {
          toggle.checked = await bridge.postMessage("preference");
          toggle.parentElement.hidden = false;
          if (toggle.checked) warmup();
          else status.textContent = "Auto-AVSR";
        }
      })
      .catch(fallback);
  }
  return {
    read(pixels) {
      if (!ready) return null;
      return bridge
        .postMessage(encodeVideo(pixels))
        .then((result) => {
          const paths = JSON.parse(result);
          if (
            !Array.isArray(paths) ||
            !paths.every((path) => Array.isArray(path) && path.length === 2)
          )
            throw Error("Invalid FLARE response");
          return paths;
        })
        .catch(() => {
          fallback();
          return null;
        });
    },
    async finish(data, result) {
      if (!result) return data;
      const second = await result;
      return ready ? combine(data, second) : data;
    },
    async check() {
      if (!window.checkFlare) return;
      if (!(await bridge.postMessage("available")))
        throw Error("Missing FLARE");
      await bridge.postMessage("ready");
      const output = await bridge.postMessage(
        encodeVideo(new Uint8Array(25 * 7744)),
      );
      if (!Array.isArray(JSON.parse(output))) throw Error("FLARE check failed");
    },
  };
}

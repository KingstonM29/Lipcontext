// The native window decides whether typing is enabled and which field
// is eligible. Browser builds have no bridge and stay caption-only.
export function post(kind, data = {}) {
  window.webkit?.messageHandlers?.lipcontext?.postMessage({ kind, ...data });
}

export function dictation(send) {
  let id = 0;
  const pending = new Map();
  return {
    begin() {
      const key = ++id;
      pending.set(key, null);
      send("begin", { id: key });
      return key;
    },
    finish(key, text, list) {
      if (!pending.has(key)) return;
      pending.set(key, { text, list });
      // A list can finish before the previous line's language check.
      for (const [id, result] of pending) {
        if (result === null) break;
        pending.delete(id);
        send("finish", { id, ...result });
      }
    },
    clear() {
      pending.clear();
      send("reset");
    },
  };
}

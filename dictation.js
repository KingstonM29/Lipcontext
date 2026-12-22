// The native window decides whether typing is enabled and which field
// is eligible. Browser builds have no bridge and stay caption-only.
export function post(kind, data = {}) {
  window.webkit?.messageHandlers?.lipcontext?.postMessage({ kind, ...data });
}

export function dictation(send) {
  let id = 0;
  let sent = null;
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
        if (result.text) sent = id;
        send("finish", { id, ...result });
      }
    },
    // Change the latest phrase. The Mac app checks that its own text is still
    // right before the cursor, and replaces only that. Empty text removes it.
    fix(key, text) {
      const waiting = pending.get(key);
      if (waiting) waiting.text = text;
      else if (key === sent) send("fix", { id: key, text });
    },
    clear() {
      sent = null;
      pending.clear();
      send("reset");
    },
  };
}

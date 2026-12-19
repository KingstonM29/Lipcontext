import { Examples } from "./personal.js";
import { loadProfile, saveProfile } from "./settings.js";

export function learningPanel(toggle, status, forget, context) {
  let examples = new Examples(),
    version = 0,
    write = 0;
  function show() {
    const n = examples.items.length;
    status.textContent = toggle.checked
      ? n
        ? n +
          " local example" +
          (n === 1 ? "" : "s") +
          " · Tap a finished word to teach it"
        : "Tap a finished word to confirm or correct it"
      : n
        ? "Paused · " + n + " saved on this device"
        : "Optional · Stores word examples on this device";
    if (toggle.checked && !context.checked)
      status.textContent =
        "Turn on Context correction to learn from new captions";
    forget.hidden = !n;
  }
  async function save() {
    show();
    const id = ++write;
    try {
      await saveProfile(
        "learning",
        !toggle.checked && !examples.items.length
          ? null
          : {
              version: 1,
              enabled: toggle.checked,
              items: examples.items,
            },
      );
    } catch {
      if (id === write) {
        status.textContent =
          "Could not update saved examples. Changes only apply to this session.";
        forget.hidden = false;
      }
    }
  }
  loadProfile("learning")
    .then((record) => {
      if (record?.version === 1) {
        examples = new Examples(record.items);
        toggle.checked = record.enabled === true;
      }
      show();
    })
    .catch(() => {
      status.textContent = "Could not read saved examples.";
      forget.hidden = false;
    })
    .finally(() => (toggle.disabled = false));
  context.addEventListener("change", show);
  toggle.onchange = () => {
    version++;
    save();
  };
  let armed;
  function disarm() {
    clearTimeout(armed);
    armed = null;
    forget.textContent = "Forget words";
  }
  forget.onclick = () => {
    if (!armed) {
      forget.textContent = "Delete all examples? Click again";
      armed = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    examples = new Examples();
    version++;
    save();
  };
  return {
    get enabled() {
      return toggle.checked;
    },
    get version() {
      return version;
    },
    suggest(data) {
      return toggle.checked && data.samples
        ? examples.suggest(data, data.samples)
        : {};
    },
    teach(previous, word, sample, original) {
      if (!toggle.checked || !sample) return previous;
      const entry = examples.teach(previous, word, sample, original);
      save();
      return entry;
    },
  };
}

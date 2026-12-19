import { note, formatWords } from "./notes.js";
// What to say when the pointer rests on each word.
export function hints(original, shown, unsure = []) {
  const before = original.split(" ");
  return shown.split(" ").map((word, i) => {
    if (word !== before[i]) return "Original: " + before[i];
    return unsure.includes(i) ? "Not sure about this word" : null;
  });
}

// Render visual results immediately. A separate worker can refine a line
// without delaying the next camera window or replacing a newer draft.
export function captions(toggle, status, final, draft, paper) {
  const worker = new Worker(new URL("./context.worker.js", import.meta.url), {
    type: "module",
  });
  let ready = false,
    failed = false,
    current = null,
    queue = [],
    lines = [],
    preview = null;
  const bullets = document.getElementById("bullets");
  let listing = false,
    basic = false;
  function setList(value) {
    listing = value;
    bullets.setAttribute("aria-pressed", String(value));
    bullets.textContent = value ? "End list" : "• Bullets";
  }
  bullets.onclick = () => setList(!listing);
  function display(line) {
    line.node.replaceChildren();
    if (line.note) {
      if (line.note.text)
        line.node.textContent = line.note.text + (line.final ? "\n" : "");
      return;
    }
    const text = toggle.checked ? line.revised : line.text;
    const words = formatWords(
      text,
      toggle.checked ? line.tags : [],
      line.final,
    );
    const notes = hints(line.text, text, line.unsure);
    words.forEach((word, i) => {
      if (i) line.node.append(" ");
      if (!notes[i]) line.node.append(word);
      else {
        const mark = document.createElement("mark");
        mark.textContent = word;
        mark.title = notes[i];
        line.node.append(mark);
      }
    });
    if (line.final) line.node.append("\n");
  }
  function complete(line) {
    if (!line?.done) return;
    line.done(line.node.textContent.trim(), !!line.note);
    line.done = null;
  }
  function settle() {
    if (current?.valid) complete(current.line);
    for (const job of queue) complete(job.line);
    queue = [];
    if (current) current.valid = false;
  }
  function update() {
    if (failed)
      status.textContent = "Context unavailable. Showing original captions.";
    else if (!toggle.checked)
      status.textContent = "Showing original lip readings.";
    else if (!ready) status.textContent = "Loading local context model…";
    else if (current?.valid || queue.length)
      status.textContent = "Checking context…";
    else
      status.textContent = basic
        ? "Context on · Basic punctuation"
        : "Context on · Check underlined words";
  }
  function pump() {
    if (ready && !current && queue.length) {
      current = queue.shift();
      const line = current.line;
      worker.postMessage({
        text: line.text,
        slots: line.slots,
        history: line.history,
      });
    }
    update();
  }
  function disable() {
    failed = true;
    ready = false;
    worker.terminate();
    settle();
    current = null;
    toggle.checked = false;
    toggle.disabled = true;
    redraw();
  }
  worker.onerror = disable;
  worker.onmessage = ({ data }) => {
    if (data.error) {
      console.warn(data.error);
      disable();
      return;
    }
    if (data.ready) ready = true;
    else {
      if (current.valid) {
        const { line } = current;
        line.revised = data.text;
        line.tags = data.tags;
        basic = !data.punctuationAvailable;
        display(line);
        complete(line);
      }
      current = null;
    }
    pump();
  };
  worker.postMessage({ init: true });
  function redraw() {
    for (const line of lines) display(line);
    if (preview) display(preview);
    update();
  }
  toggle.onchange = () => {
    if (!toggle.checked) {
      settle();
    }
    redraw();
  };
  return {
    render(data, isFinal, done) {
      if (current && !current.line.final) current.valid = false;
      queue = queue.filter((job) => job.line.final);
      preview = null;
      draft.replaceChildren();
      if (data.text) {
        const node = document.createElement("span");
        const line = {
          node,
          done,
          final: isFinal,
          text: data.text,
          revised: data.text,
          slots: data.slots || [],
          unsure: data.unsure,
          note: note(data.text, listing),
          history: lines
            .slice(-2)
            .filter((l) => !l.note && l.text !== data.text)
            .map((l) => l.text)
            .join(". "),
        };
        if (isFinal) {
          if (line.note) setList(line.note.continues);
          lines.push(line);
          final.append(node);
        } else {
          preview = line;
          draft.append(node);
        }
        display(line);
        if (toggle.checked && !line.note) {
          // Drop old pending work on slow devices, retaining visual captions.
          if (queue.length >= 3) complete(queue.shift().line);
          queue.push({ line, valid: true });
        } else complete(line);
      } else if (done) done("", false);
      paper.scrollTop = paper.scrollHeight;
      pump();
    },
    clear() {
      if (current) current.valid = false;
      setList(false);
      lines = [];
      queue = [];
      preview = null;
      draft.replaceChildren();
      final.replaceChildren();
      update();
    },
  };
}

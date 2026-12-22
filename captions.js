import { applyFixes } from "./choices.js";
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
export function captions(toggle, status, final, draft, paper, fixer, learning) {
  const worker = new Worker(new URL("./context.worker.js", import.meta.url), {
    type: "module",
  });
  const taught = new WeakMap();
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
    const shown = text.split(" ");
    const notes = hints(line.text, text, line.unsure);
    const kept = shown.map((_, i) => i).filter((i) => line.fixes.get(i) !== "");
    if (!kept.length) return;
    // A typed fix can hold spaces. Keep it as one word while formatting.
    const saved = line.phrase?.split(" ");
    const words = saved
      ? kept.map((i) => line.fixes.get(i) ?? saved[i])
      : formatWords(
          kept
            .map((i) =>
              (line.fixes.get(i) ?? shown[i]).replaceAll(" ", "\u00a0"),
            )
            .join(" "),
          toggle.checked ? kept.map((i) => line.tags[i]) : [],
          line.final,
        );
    kept.forEach((i, at) => {
      if (at) line.node.append(" ");
      const doubted = notes[i] && !line.fixes.has(i);
      const node = document.createElement(doubted ? "mark" : "span");
      node.textContent = words[at].replaceAll("\u00a0", " ");
      if (doubted) node.title = notes[i];
      else if (saved) node.title = "From your phrases";
      if (line.final) {
        node.className = "word";
        if (doubted) {
          node.tabIndex = 0;
          node.setAttribute("role", "button");
        }
        node.onclick = () => fix(line, i, shown[i], node);
        node.onkeydown = (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          node.onclick();
        };
      }
      line.node.append(node);
    });
    if (line.final) line.node.append("\n");
  }
  // Offer what else the lips could have said. Only the caption changes, not
  // text already typed into another app.
  function fix(line, i, shown, node) {
    if (document.body.classList.contains("dictating")) return;
    if (!getSelection().isCollapsed) return;
    const now = line.fixes.get(i) ?? shown;
    const canTeach =
      toggle.checked &&
      learning.enabled &&
      line.version === learning.version &&
      line.samples?.[i];
    const words = [
      shown,
      line.text.split(" ")[i],
      canTeach && line.hints?.[i],
      ...(line.choices[i] ?? []),
    ];
    fixer.open(
      node,
      [...new Set(words)].filter((word) => word && word !== now),
      (word) => {
        line.fixes.set(i, word);
        if (
          canTeach &&
          line.version === learning.version &&
          line.samples?.[i]
        ) {
          const sample = line.samples[i];
          taught.set(
            sample,
            learning.teach(
              taught.get(sample),
              word,
              sample,
              line.text.split(" ")[i],
            ),
          );
        }
        display(line);
      },
      canTeach && /^[a-z]+(?:[’'][a-z]+)*$/i.test(now) ? now : null,
    );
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
        : "Context on · Tap a word to fix it";
  }
  function pump() {
    if (ready && !current && queue.length) {
      current = queue.shift();
      const line = current.line;
      worker.postMessage({
        text: line.text,
        slots: line.slots,
        suggestions: line.version === learning.version ? line.suggestions : [],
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
        const stale =
          line.version !== learning.version && data.text !== data.corrected;
        line.revised = stale ? data.corrected : data.text;
        line.tags = stale ? [] : data.tags;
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
  // The words of a finished line, with what else each could have been.
  function wordsOf(line) {
    const shown = (toggle.checked ? line.revised : line.text).split(" "),
      read = line.text.split(" ");
    return shown.flatMap((word, i) => {
      const now = line.fixes.get(i) ?? word;
      if (!now) return [];
      const others = [word, read[i], line.hints?.[i], ...(line.choices[i] ?? [])];
      return {
        text: now,
        others: [...new Set(others)].filter((other) => other && other !== now),
      };
    });
  }
  return {
    // The line a sign would be about. Lists are fixed by hand.
    latest() {
      const line = lines.at(-1);
      return line && !line.note && line.node.textContent.trim() ? line : null;
    },
    shown: (line) => line.node.textContent.trim(),
    // The few lines before one, for its topic.
    earlier: (line) =>
      lines
        .slice(0, lines.indexOf(line))
        .slice(-4)
        .map((l) => l.node.textContent.trim())
        .filter(Boolean),
    words: wordsOf,
    // Replace a whole finished line. Empty text removes it.
    rewrite(line, text, done) {
      if (!lines.includes(line)) return;
      fixer.close();
      if (current?.line === line) current.valid = false;
      queue = queue.filter((job) => job.line !== line);
      complete(line);
      const same = text.split(" ").length === line.text.split(" ").length;
      // A saved phrase keeps the punctuation the person gave it.
      const saved = /[^a-z' ]/.test(text);
      Object.assign(line, {
        done,
        text,
        revised: text,
        phrase: saved ? text : undefined,
        choices: same ? line.choices : [],
        fixes: new Map(),
        slots: [],
        suggestions: [],
        unsure: [],
        tags: [],
        samples: null,
        hints: null,
      });
      if (!text) {
        lines.splice(lines.indexOf(line), 1);
        line.node.remove();
        line.node.textContent = "";
        complete(line);
      } else {
        display(line);
        // The words are settled. This pass only adds punctuation.
        if (toggle.checked && !saved) queue.push({ line, valid: true });
        else complete(line);
      }
      pump();
    },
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
          choices: data.choices || [],
          version: learning.version,
          samples: data.samples,
          ...learning.suggest(data),
          tags: [],
          fixes: new Map(),
          phrase: data.phrase,
          note: data.phrase && !listing ? null : note(data.text, listing),
          history: lines
            .slice(-2)
            .filter((l) => !l.note && l.text !== data.text)
            .map((l) => applyFixes(l.text, l.fixes))
            .join(". "),
        };
        if (isFinal) {
          if (line.note) setList(line.note.continues);
          lines.push(line);
          // Keep only recent word features available for teaching.
          if (lines.length > 30) {
            const old = lines.at(-31);
            old.samples = old.hints = null;
          }
          final.append(node);
        } else {
          preview = line;
          draft.append(node);
        }
        display(line);
        if (toggle.checked && !line.note && !line.phrase) {
          // Drop old pending work on slow devices, retaining visual captions.
          if (queue.length >= 3) complete(queue.shift().line);
          queue.push({ line, valid: true });
        } else complete(line);
      } else if (done) done("", false);
      paper.scrollTop = paper.scrollHeight;
      pump();
    },
    clear() {
      fixer.close();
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

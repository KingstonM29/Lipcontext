// A menu for a caption that came out wrong, over the camera picture. Point at a
// row and pinch, click it, or press its number.
const GUARD = 400;

// Distances in pixels. A fingertip shakes by a share of the picture, not by a
// fixed amount, so both grow with the menu. `reach` is how far outside a target the
// dot still picks it. `stick` is how much nearer another target has to be
// before the pick moves there.
export function snapping(width, height) {
  const side = Math.min(width, height);
  return { reach: side * 0.1, stick: side * 0.035 };
}

// The index of the target to pick, or -1. Targets are rectangles.
export function nearest(targets, point, current, { reach, stick }) {
  const far = targets.map((t) =>
    Math.hypot(
      Math.max(t.left - point.x, 0, point.x - t.right),
      Math.max(t.top - point.y, 0, point.y - t.bottom),
    ),
  );
  const best = far.indexOf(Math.min(...far));
  if (current in far) {
    // Closing the fingers moves the fingertip, so a pinch keeps its target.
    if (point.pinching && far[current] <= reach) return current;
    if (far[current] <= reach + stick && far[current] - far[best] <= stick)
      return current;
  }
  return far[best] <= reach ? best : -1;
}

// Runs one action per opening, after closing the menu. Early ones are dropped:
// the menu can open under a hand or a mouse that is already clicking.
export function oneShot(close, opened) {
  let used = false;
  return (action, time, always = false) => {
    if (used || (!always && time - opened < GUARD)) return false;
    used = true;
    close();
    action?.();
    return true;
  };
}

// The parts of a sentence with the spaces between them. If the parts do not add
// up to the sentence, the sentence is right.
export function pieces({ text, parts = [] }) {
  const join = (gap) =>
    parts.map((part, i) => ({
      text: (i ? gap : "") + part.text,
      changed: !!part.changed,
    }));
  for (const gap of ["", " "]) {
    const joined = join(gap);
    if (joined.map((part) => part.text).join("") === text) return joined;
  }
  return [{ text, changed: false }];
}

function make(tag, name, ...children) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  node.append(...children);
  return node;
}

const typingIn = (node) =>
  !!node?.matches?.(
    "textarea, select, [contenteditable]:not([contenteditable=false]), input:not([type=checkbox], [type=radio], [type=button], [type=submit])",
  );

export function makeAnswers(box) {
  const title = make("h2"),
    shownText = make("p", "answersShown"),
    hint = make("p", "answersHint"),
    leave = make("button", "answersClose", "Close"),
    body = make("div", "answersBody"),
    status = make("p", "answersStatus"),
    dot = make("div", "answersDot"),
    field = make("input", "answersType");
  title.id = "answersTitle";
  leave.type = "button";
  status.setAttribute("role", "status");
  dot.setAttribute("aria-hidden", "true");
  hint.setAttribute("aria-hidden", "true");
  dot.hidden = true;
  field.type = "text";
  field.placeholder = "Type how it starts";
  field.setAttribute("aria-label", field.placeholder);
  for (const name of ["autocomplete", "autocorrect", "autocapitalize"])
    field.setAttribute(name, "off");
  field.spellcheck = false;
  field.maxLength = 200;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-labelledby", title.id);
  box.tabIndex = -1;
  box.replaceChildren(
    make("div", "answersTop", make("div", "", title, shownText, hint), leave),
    field,
    body,
    status,
    dot,
  );

  let choose = null,
    keep,
    targets = [],
    picked = -1,
    from = null,
    speak;

  const idle = () =>
    field.hidden
      ? "Raise a hand, or press a key"
      : field.value
        ? "Press 1, 2 or 3 to choose"
        : "Type its first letters, or raise a hand";
  function pick(index) {
    if (index === picked) return;
    targets[picked]?.classList.remove("on");
    picked = index;
    targets[picked]?.classList.add("on");
  }
  function close() {
    if (box.hidden) return;
    const inside = box.contains(document.activeElement);
    clearTimeout(speak);
    removeEventListener("keydown", onKey);
    pick(-1);
    dot.hidden = true;
    box.classList.remove("pointing");
    box.hidden = true;
    choose = null;
    targets = [];
    if (inside && from?.isConnected) from.focus();
    from = null;
  }
  function onKey(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      choose(keep, performance.now(), true);
    } else if (event.target === field && /^[1-3]$/.test(event.key)) {
      // Readings have no digits, so a digit always means a row.
      event.preventDefault();
      body.querySelector(`[data-key="${event.key}"]`)?.click();
    } else if (event.target === field) {
      if (event.key !== "Enter" || event.repeat) return;
      event.preventDefault();
      body.querySelector(".answersRow, .answersExact:not(:disabled)")?.click();
    } else if (
      !field.hidden &&
      !typingIn(event.target) &&
      /^[a-z']$/i.test(event.key)
    ) {
      // The letter itself lands in the field.
      field.focus({ preventScroll: true });
    } else if (!typingIn(event.target) && !event.repeat) {
      const row = body.querySelector(`[data-key="${CSS.escape(event.key)}"]`);
      if (!row) return;
      event.preventDefault();
      row.click();
    }
  }
  function button(name, action, ...children) {
    const node = make("button", name, ...children);
    node.type = "button";
    node.onclick = () => choose?.(action, performance.now());
    return node;
  }
  function sentences(options, onPick) {
    return options.slice(0, 3).map((option, i) => {
      const words = make("span", "answersText");
      for (const part of pieces(option))
        words.append(make(part.changed ? "b" : "span", "", part.text));
      const row = button(
        "answersRow",
        () => onPick(option.text),
        make("span", "answersNumber", String(i + 1)),
        words,
      );
      row.dataset.key = i + 1;
      row.setAttribute("aria-keyshortcuts", i + 1);
      return row;
    });
  }
  // Swaps what can be chosen while the menu stays open.
  function fill(content) {
    pick(-1);
    body.replaceChildren(...content);
    targets = [...box.querySelectorAll("button")];
  }
  let update = () => {};
  function show(heading, caption, onKeep, content, spoken, onType) {
    close();
    field.value = "";
    field.hidden = !onType;
    field.oninput = () => onType(field.value);
    box.classList.toggle("typable", !!onType);
    title.textContent = heading;
    shownText.textContent = caption;
    shownText.hidden = !caption;
    body.replaceChildren(...content);
    keep = onKeep;
    choose = oneShot(close, performance.now());
    leave.onclick = () => choose?.(keep, performance.now(), true);
    status.textContent = "";
    hint.textContent = idle();
    box.hidden = false;
    box.scrollIntoView({ block: "nearest" });
    targets = [...box.querySelectorAll("button")];
    addEventListener("keydown", onKey);
    // Someone typing keeps their cursor. The menu is still announced.
    if (!typingIn(document.activeElement)) {
      from = document.activeElement;
      box.focus({ preventScroll: true });
    }
    speak = setTimeout(() => (status.textContent = spoken), 100);
  }

  return {
    get isOpen() {
      return !box.hidden;
    },
    // Closes without calling anything back.
    close,
    // New sentences for what was typed. `busy` means more may come.
    update: (options, busy) => update(options, busy),
    open({ shown, options, onPick, onWord, onAgain, onRemove, onKeep, onType }) {
      const plain = (options) => {
        const rows = sentences(options, onPick);
        const again = button(rows.length ? "" : "main", onAgain, "Say it again");
        return [
          ...rows,
          make(
            "div",
            "answersActions",
            again,
            button("", onWord, "Fix one word"),
            button("", onRemove, "Remove"),
          ),
        ];
      };
      const typed = (options, busy) => {
        const text = field.value.replace(/\s+/g, " ").trim();
        const exact = button("answersExact", () => onPick(text), `Use “${text}”`);
        // Enter must not use half a sentence while the rest is being read.
        exact.disabled = busy && !options.length;
        return [
          ...sentences(options, onPick),
          make("div", "answersActions one", exact),
        ];
      };
      update = (options, busy) => {
        const some = !!field.value.trim();
        fill(some ? typed(options, busy) : plain(options));
        hint.textContent = busy ? "Reading your lips again…" : idle();
        if (busy) return;
        clearTimeout(speak);
        speak = setTimeout(() => {
          status.textContent = options.map(({ text }) => text).join(". ");
        }, 100);
      };
      const rows = options.slice(0, 3);
      const count = rows.length;
      show(
        count ? "Did you mean one of these?" : "No other sentences found",
        shown,
        onKeep,
        plain(options),
        count
          ? `${count} other ${count > 1 ? "sentences" : "sentence"}. Press ${count > 1 ? `1 to ${count}` : "1"} to choose, type how the sentence starts, or press Escape to keep the caption.`
          : "No other sentences found. You can say it again, or press Escape to keep the caption.",
        onType,
      );
    },
    // Things the app could do, each a plain label.
    openChoices({ heading, shown, options, onPick, onAgain, onKeep }) {
      const rows = options.map((text, i) => {
        const row = button(
          "answersRow",
          () => onPick(i),
          make("span", "answersNumber", String(i + 1)),
          make("span", "answersText", text),
        );
        row.dataset.key = i + 1;
        row.setAttribute("aria-keyshortcuts", i + 1);
        return row;
      });
      const actions = make(
        "div",
        "answersActions two",
        button("", onAgain, "Say it again"),
        button("", onKeep, "Cancel"),
      );
      show(
        heading,
        shown,
        onKeep,
        [...rows, actions],
        `${options.join(". ")}. Press a number to choose, or Escape to cancel.`,
      );
    },
    openWords({ words, onPick, onKeep }) {
      const list = make(
        "div",
        "answersWords",
        ...words.map((word, i) => button("", () => onPick(i), word)),
      );
      show(
        "Which word is wrong?",
        "",
        onKeep,
        [list],
        "Choose the wrong word, or press Escape to keep the caption.",
      );
    },
    // x and y are shares of the box, which covers the camera picture.
    point({ visible, seen, x, y, pinching, clicked }) {
      if (box.hidden) return;
      const next = visible
        ? "Pinch to choose"
        : seen
          ? "Hand found. Point your index finger"
          : idle();
      if (hint.textContent !== next) hint.textContent = next;
      dot.hidden = !visible;
      box.classList.toggle("pointing", !!visible);
      if (!visible) return pick(-1);
      const { left, top, width, height } = box.getBoundingClientRect();
      dot.style.translate = `${x * width}px ${y * height}px`;
      const at = { x: left + x * width, y: top + y * height, pinching };
      dot.classList.toggle("pinching", !!pinching);
      pick(
        nearest(
          targets.map((target) => target.getBoundingClientRect()),
          at,
          picked,
          snapping(width, height),
        ),
      );
      if (clicked) targets[picked]?.click();
    },
  };
}

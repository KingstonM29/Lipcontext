// A small menu for correcting one word of a caption.
export function makeFixer(box) {
  const options = box.querySelector("#fixOptions"),
    input = box.querySelector("input");
  let finish = null,
    from = null;
  function close(refocus) {
    if (box.hidden) return;
    box.hidden = true;
    finish = null;
    if (refocus && from?.isConnected) from.focus();
  }
  function use(word) {
    const done = finish;
    close();
    done?.(word);
  }
  box.querySelector("form").onsubmit = (event) => {
    event.preventDefault();
    const word = input.value.trim().replace(/\s+/g, " ");
    if (word) use(word);
  };
  box.querySelector("#fixRemove").onclick = () => use("");
  addEventListener("keydown", (event) => {
    if (event.key === "Escape") close(true);
  });
  addEventListener("pointerdown", (event) => {
    if (!box.contains(event.target)) close();
  });
  addEventListener("resize", () => close());
  return {
    close,
    open(anchor, words, done, confirmedWord) {
      const confirm = box.querySelector("#fixConfirm");
      confirm.hidden = !confirmedWord;
      confirm.onclick = () => use(confirmedWord);
      options.replaceChildren(
        ...words.map((word) => {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = word;
          button.onclick = () => use(word);
          return button;
        }),
      );
      input.value = "";
      finish = done;
      from = anchor;
      box.hidden = false;
      const at = anchor.getBoundingClientRect(),
        size = box.getBoundingClientRect();
      const below = at.bottom + 8 + size.height <= innerHeight;
      box.style.left =
        Math.max(8, Math.min(at.left, innerWidth - size.width - 8)) + "px";
      box.style.top =
        Math.max(8, below ? at.bottom + 8 : at.top - size.height - 8) + "px";
      (options.firstChild ?? input).focus();
    },
  };
}

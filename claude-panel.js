import {
  captionRequest,
  commandRequest,
  cost,
  offer,
  readCaption,
  readCommands,
} from "./assistant.js";

const ARMED = 12000; // ms to start mouthing a command

// The Claude switch, captions it improves and the command mode. Only the Mac
// app can hold a key, so the browser version hides all of it.
export function claudePanel($, { captions, review, fix, say }) {
  const bridge = window.webkit?.messageHandlers?.claude;
  let on = false,
    key = false,
    turn = 0, // only the latest caption is worth waiting for
    spent = 0,
    asked = 0,
    mode = null, // null, "armed", "reading" or "asking"
    since = null,
    phrase = null;
  const status = (text) => ($("claudeState").textContent = text);
  function controls() {
    $("claude").checked = on;
    $("claude").disabled = !key;
    $("claudeKey").textContent = key ? "Remove API key" : "Add API key";
    $("command").hidden = !on;
    $("command").textContent = mode ? "Cancel command" : "Command";
    $("commandCoach").hidden = !mode;
    if (!key) status("Add a key to improve captions and use commands");
    else if (!on) status("Off · Everything stays on this Mac");
    else if (asked)
      status(
        `On · ${asked} ${asked > 1 ? "requests" : "request"}, about $${spent.toFixed(2)} plus web searches`,
      );
    else status("On · Sends the words you mouth to Anthropic, never video");
  }
  const prompt = (text) => ($("commandPrompt").textContent = text);
  function setMode(next) {
    mode = next;
    since = null;
    if (!next) phrase = null;
    controls();
  }
  async function refresh(kind, data) {
    try {
      ({ key, on } = await bridge.postMessage({ kind, ...data }));
      if (!on) setMode(null);
      controls();
    } catch (e) {
      controls();
      status(String(e?.message ?? e));
    }
  }
  async function ask(body) {
    const reply = JSON.parse(
      await bridge.postMessage({ kind: "ask", body: JSON.stringify(body) }),
    );
    asked++;
    spent += cost(reply.usage);
    controls();
    return reply;
  }
  if (bridge) {
    $("claudeRow").hidden = false;
    $("claude").onchange = () =>
      refresh("switch", { on: $("claude").checked });
    $("claudeKey").onclick = () => refresh(key ? "removeKey" : "addKey");
    $("command").onclick = () => (mode ? api.cancel() : api.arm());
    refresh("status");
  }

  const api = {
    get on() {
      return on;
    },
    get mode() {
      return mode;
    },
    // A finished caption is on screen. Improve it if it is still untouched
    // when the answer comes.
    async caption(line, reading, id) {
      const mine = ++turn;
      if (!on || !line || reading.phrase) return;
      const before = captions.shown(line);
      try {
        const reply = readCaption(
          await ask(captionRequest(reading, before, captions.earlier(line))),
        );
        if (!reply || !on) return;
        const { text, sure, others } = reply;
        const was = line.revised;
        const change =
          sure &&
          mine === turn &&
          !review.isOpen &&
          !line.fixes.size &&
          captions.latest() === line &&
          text !== was;
        offer(reading, change ? [was, ...others] : [text, ...others]);
        if (change) captions.rewrite(line, text, (typed) => fix(id, typed));
      } catch (e) {
        status("Claude: " + String(e?.message ?? e));
      }
    },
    // The next phrase is a command, not a caption.
    arm() {
      if (!on || mode) return;
      review.clear();
      setMode("armed");
      prompt("Mouth a command, like “search for pizza near me”");
      say("Commands: open the browser, search, or find a song.");
    },
    cancel(message = "Command canceled.") {
      if (!mode) return;
      setMode(null);
      say(message);
    },
    // Call for every frame. True while the lips should not be read.
    frame(time) {
      if (mode === "armed") {
        since ??= time;
        if (time - since > ARMED) api.cancel("No command seen.");
      }
      return mode === "asking";
    },
    // A phrase begins. An armed command takes it.
    begin(id) {
      if (mode !== "armed") return;
      setMode("reading");
      phrase = id;
    },
    takes: (id) => phrase !== null && id === phrase,
    draft: (text) => text && mode === "reading" && prompt(`“${text}”`),
    async command(reading, id) {
      if (!reading.text) return api.cancel("No words detected. Try again.");
      setMode("asking");
      prompt(`Asking Claude about “${reading.text}”…`);
      try {
        const commands = readCommands(await ask(commandRequest(reading)));
        if (mode !== "asking" || phrase !== id) return; // canceled meanwhile
        setMode(null);
        if (!commands.length)
          return say("That did not look like a command. Try again.");
        review.choose({
          heading: "Do this?",
          shown: reading.text,
          options: commands.map(({ label }) => label),
          onAgain: api.arm,
          onPick(at) {
            const { action, text } = commands[at];
            say(commands[at].label);
            bridge
              .postMessage({ kind: "open", action, text })
              .catch((e) => say(String(e?.message ?? e)));
          },
        });
      } catch (e) {
        api.cancel("Claude: " + String(e?.message ?? e));
      }
    },
  };
  return api;
}

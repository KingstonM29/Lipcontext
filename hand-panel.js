import { HandCapture, restoreHand } from "./hand-calibration.js";

// The hand calibration button and its prompts over the camera picture.
export function handPanel($, { pointer, save, say, begin }) {
  let own = null,
    capture = null,
    ready = false;
  function controls() {
    $("handCal").textContent = capture
      ? "Cancel"
      : own
        ? "Recalibrate hand"
        : "Calibrate hand";
    $("handCal").disabled = !ready;
    $("handReset").hidden = !own || !!capture;
    $("handCoach").hidden = !capture;
  }
  function use(profile) {
    own = profile;
    pointer.tune(own?.pinch);
    controls();
  }
  function cancel(message = "Hand calibration canceled.") {
    if (!capture) return;
    capture = null;
    controls();
    say(message);
  }
  $("handCal").onclick = () => {
    if (capture) return cancel();
    begin();
    capture = new HandCapture();
    $("handPrompt").textContent = "";
    $("handProgress").value = 0;
    controls();
    $("stage").scrollIntoView({ block: "nearest" });
    say("Follow the prompts over the camera picture.");
  };
  $("handReset").onclick = () => {
    use(null);
    save();
    say("Hand calibration removed. The usual reach and pinch are back.");
  };
  controls();
  return {
    get active() {
      return !!capture;
    },
    get profile() {
      return own;
    },
    restore: (saved) => use(restoreHand(saved)),
    // The camera and the hand model are running.
    ready(on) {
      ready = on;
      if (!on) cancel();
      controls();
    },
    cancel,
    // Call for every frame while active. Returns what to draw with the hand.
    push(frame) {
      const out = capture.push(frame);
      if ($("handPrompt").textContent !== out.label)
        $("handPrompt").textContent = out.label;
      $("handProgress").value = out.progress;
      if (out.profile) {
        capture = null;
        use(out.profile);
        save();
        say("Hand calibrated. Shake your head twice after a caption to try it.");
      }
      return out;
    },
  };
}

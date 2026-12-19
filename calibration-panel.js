import {
  geometry,
  issue,
  fit,
  calibrated,
  MovementCapture,
  verifyDistance,
} from "./calibration.js";
const $ = (id) => document.getElementById(id);
const names = ["chin", "forward", "lipHeight", "philtrum"];
function empty() {
  for (const id of [
    ...names,
    "jawOpen",
    "mouthPucker",
    "depth",
    "openSize",
    "widthSize",
  ])
    $(id).textContent = "–";
}

export function calibrationPanel(card) {
  let base = null,
    capture = null,
    shown = 0,
    lastTime = 0,
    lastError = "";
  const help = $("calInfo").textContent;
  const status = (text) => {
    if ($("calStatus").textContent !== text) $("calStatus").textContent = text;
  };
  function controls() {
    $("capture").textContent = capture
      ? "Cancel"
      : base
        ? "Recalibrate"
        : "Capture rest pose";
    $("pd").disabled = $("cm").disabled = !!capture;
    $("rangeCal").hidden = !base || !!capture;
    $("rangeCal").textContent = base?.poses
      ? "Repeat movements"
      : "Calibrate movements";
    $("verifyForm").hidden = !base?.cm || !!capture;
    $("calCoach").hidden = !capture;
    $("calRange").hidden = !base?.poses;
    if (base?.poses) {
      const size = (n) =>
        (n * (base.scale ?? 100)).toFixed(1) + (base.scale ? " mm" : "%");
      const { open, round, spread } = base.poses;
      $("calRange").textContent =
        "Open gap " +
        size(open) +
        " · Rounded width " +
        size(round) +
        " · Spread width " +
        size(spread);
    }
  }
  function reset() {
    base = capture = null;
    lastError = "";
    $("calInfo").textContent = help;
    $("verification").textContent = "";
    $("second").value = "";
    status("Optional · start the camera first");
    empty();
    controls();
  }
  function prompt(text, progress = 0) {
    $("calPrompt").textContent = text;
    $("calProgress").value = progress;
    status(text);
  }
  function begin(mode) {
    lastError = "";
    capture = {
      mode,
      samples: [],
      pd: $("pd").valueAsNumber || null,
      cm: $("cm").valueAsNumber || null,
    };
    if (mode === "movement") capture.trial = new MovementCapture(base);
    if (mode === "verify") {
      capture.measured = $("second").valueAsNumber;
      $("verification").textContent = "";
    }
    prompt("Look straight at the camera");
    controls();
  }
  function cancel() {
    capture = null;
    controls();
    status("Capture canceled");
  }
  $("calForm").onsubmit = (e) => {
    e.preventDefault();
    if (capture) cancel();
    else begin("rest");
  };
  $("rangeCal").onclick = () => begin("movement");
  $("verifyForm").onsubmit = (e) => {
    e.preventDefault();
    if (!base?.cm || capture) return;
    if (Math.abs($("second").valueAsNumber - base.cm) < 5) {
      $("verification").textContent =
        "Use a second distance at least 5 cm from the first.";
      return;
    }
    begin("verify");
  };
  $("resetCal").onclick = () => {
    $("calForm").reset();
    reset();
  };
  $("calibration").ontoggle = () => {
    if (!$("calibration").open && capture) cancel();
  };

  function sample(g, time) {
    const { samples, mode } = capture;
    if (mode === "movement") {
      const result = capture.trial.push(g, time);
      if (!result.done) return prompt(result.label, result.progress);
      base = result.profile;
    } else {
      if (time - lastTime > 250) samples.length = 0;
      lastTime = time;
      const reason = issue(g);
      if (reason) {
        samples.length = 0;
        return prompt(reason);
      }
      samples.push({ ...g, time });
      const elapsed = time - samples[0].time;
      const progress =
        mode === "rest"
          ? Math.min(samples.length / 30, elapsed / 1800)
          : Math.min(samples.length / 15, elapsed / 1000);
      if (progress < 1)
        return prompt("Rest your lips together and hold still", progress);
      if (mode === "verify") {
        const { predicted, error } = verifyDistance(
          samples,
          base,
          capture.measured,
        );
        $("verification").textContent =
          "Estimated " +
          predicted.toFixed(1) +
          " cm · Measured " +
          capture.measured +
          " cm · " +
          error.toFixed(1) +
          "% error";
      } else {
        base = fit(samples, { pd: capture.pd, cm: capture.cm, card: card() });
        const ref = base.scale
          ? base.source + " · estimated mm"
          : "Relative · % of eye spacing";
        $("calInfo").textContent =
          ref +
          " · " +
          samples.length +
          " frames" +
          (base.focalPx
            ? " · effective focal length ≈ " + Math.round(base.focalPx) + " px"
            : "") +
          ". Chin drop and lip advance are relative to rest. Reset after a change of person or camera zoom.";
        $("verification").textContent = "";
        $("second").value = "";
      }
    }
    capture = null;
    controls();
  }

  function update(face, frame, time, w, h, expressions) {
    if (base && (w !== base.w || h !== base.h)) reset();
    const g = geometry(face, w, h);
    if (capture && document.body.classList.contains("dictating")) cancel();
    const collecting = !!capture;
    if (capture) {
      try {
        sample(frame ? g : null, time);
      } catch (error) {
        lastError = error.message;
        cancel();
        status(lastError);
      }
    }
    $("capture").disabled = !capture && !frame;
    $("rangeCal").disabled = !frame;
    const values = calibrated(g, base);
    if (values && frame && !collecting) {
      frame.gap = g.open;
      frame.width = g.width;
      frame.thresholds = base.thresholds;
    }
    if (!face) empty();
    if (!collecting && !lastError) {
      if (!frame) status("Waiting for a face");
      else if (!base) status("Set a rest pose and scale");
      else if (!values) status("Face forward to resume measurements");
      else
        status(
          base.poses
            ? "Rest and movements calibrated"
            : "Rest pose saved · try Calibrate movements",
        );
    }
    if (face && time - shown >= 120) {
      shown = time;
      for (const name of ["jawOpen", "mouthPucker"]) {
        const score = expressions?.find(
          (item) => item.categoryName === name,
        )?.score;
        $(name).textContent = score == null ? "–" : score.toFixed(2);
      }
      for (const name of names)
        $(name).textContent = values
          ? "≈ " + Math.round(values[name]) + " " + values.unit
          : "–";
      $("depth").textContent = values?.cm
        ? "≈ " + Math.round(values.cm) + " cm"
        : "–";
    }
    return { base, values, g, collecting };
  }
  return {
    update,
    clear() {
      reset();
      shown = lastTime = 0;
      $("capture").disabled = true;
    },
  };
}

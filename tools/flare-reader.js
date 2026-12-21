import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// Use the same private stdin/stdout protocol as the Mac app.
export function flareReader() {
  const root =
    process.env.LIPCONTEXT_FLARE_DIR ??
    join(homedir(), "Library/Application Support/Lipcontext/flare");
  const python = join(root, "env/bin/python"),
    model = join(root, "flare-large.pt");
  if (!existsSync(python) || !existsSync(model))
    throw Error("Run bash tools/setup-flare.sh first.");
  const child = spawn(
    python,
    ["-I", fileURLToPath(new URL("./flare.py", import.meta.url)), model],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let failure;
  child.on("error", (e) => (failure = e));
  child.stdin.on("error", (e) => (failure = e));
  return {
    async read(pixels) {
      child.stdin.write(Buffer.from(pixels).toString("base64") + "\n");
      const reply = await lines.next();
      if (failure || reply.done)
        throw failure ?? Error("FLARE stopped before returning a result.");
      return JSON.parse(reply.value);
    },
    close() {
      child.stdin.end();
    },
  };
}

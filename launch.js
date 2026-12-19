// Build output is served only on loopback. A stable origin lets Chrome
// remember the camera permission between sessions.
import { preview } from "vite";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4173, strictPort: false, open: false },
});
const url = server.resolvedUrls.local[0];
if (process.argv.includes("--check")) {
  try {
    const res = await fetch(url);
    if (!res.ok || !(await res.text()).includes("Live transcript"))
      throw Error("Missing live app");
    console.log("Local launch check passed", url);
  } finally {
    await server.close();
  }
  process.exit(0);
}
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
console.log(
  "Lipcontext is running at " +
    url +
    "   Press Control-C here to stop the server.",
);
const child = existsSync(chrome)
  ? spawn(chrome, ["--app=" + url, "--window-size=1180,860"], {
      stdio: "ignore",
      detached: true,
    })
  : spawn("open", [url], { stdio: "ignore", detached: true });
child.on("error", () => console.log("Open " + url + " in Chrome."));
child.unref();

"use strict";
// Isolated real-browser test. Uses the existing esbuild + React lockfile and
// installed Chromium/Chrome, without external network or new dependencies.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");
const esbuild = require("esbuild");
const { removeBrowserFixture } = require("./account-refresh-cleanup.cjs");

const frontend = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stell-account-browser-"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function chromePath() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const names = process.platform === "win32" ? ["chrome.exe", "msedge.exe"] :
    ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"];
  for (const n of names) {
    const result = spawnSync(process.platform === "win32" ? "where" : "which", [n], { encoding: "utf8" });
    if (result.status === 0 && result.stdout.trim()) return result.stdout.trim().split(/\r?\n/)[0];
  }
  throw Error("Chromium/Chrome not installed; set CHROME_BIN. No test skipped.");
}
async function waitFor(fn, label, deadlineMs = 18000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch { /* browser not ready yet */ }
    await sleep(80);
  }
  throw Error("Timed out: " + label);
}
async function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(String(e.data));
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      msg.error ? waiter.reject(Error(JSON.stringify(msg.error))) : waiter.resolve(msg.result);
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return {
    send(method, params) {
      return new Promise((resolve, reject) => {
        const next = ++id;
        pending.set(next, { resolve, reject });
        ws.send(JSON.stringify({ id: next, method, params }));
        setTimeout(() => {
          if (pending.delete(next)) reject(Error("CDP timeout: " + method));
        }, 5000).unref();
      });
    },
    close: () => ws.close(),
  };
}

async function main() {
  let child, server, cdp;
  let chromeLogs = "";
  try {
    await esbuild.build({
      entryPoints: [path.join(frontend, "scripts/account-refresh-browser-fixture.tsx")],
      outfile: path.join(tmp, "bundle.js"),
      bundle: true, platform: "browser", format: "iife", target: "chrome110",
      jsx: "automatic", tsconfig: path.join(frontend, "tsconfig.json"),
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [{
        name: "isolate-unrelated-ai-workbench",
        setup(build) {
          // The actual account component is bundled; only the unrelated
          // AI chat/voice UI is stubbed to avoid provider dependencies.
          build.onResolve({ filter: /^\.\/AiWorkbench$/ }, (args) =>
            args.importer.endsWith("AccountRouting.tsx")
              ? { path: "stub-ai-workbench", namespace: "fixture" } : undefined
          );
          build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            contents: "export default function AiWorkbench(){return null;} export function Voice(){return null;}",
            loader: "js",
          }));
        },
      }],
    });
    const js = fs.readFileSync(path.join(tmp, "bundle.js"));
    server = http.createServer((req, res) => {
      res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none';");
      if (req.url === "/bundle.js") {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8"); res.end(js);
      } else if (req.url === "/") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end('<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Account refresh browser fixture</title></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
      } else { res.writeHead(404); res.end(); }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = "http://127.0.0.1:" + server.address().port + "/";
    const browserProfile = path.join(tmp, "chrome-profile");
    fs.mkdirSync(browserProfile);
    const args = [
      "--headless=new", "--disable-background-networking", "--disable-dev-shm-usage",
      "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0",
      "--user-data-dir=" + browserProfile, "--disable-gpu",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
      // Fixture-only isolated Ubuntu CI runner; no external network or credentials.
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      url,
    ];
    child = spawn(chromePath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (b) => { chromeLogs = (chromeLogs + b.toString()).slice(-3000); });
    const port = await waitFor(() => {
      const p = path.join(browserProfile, "DevToolsActivePort");
      return fs.existsSync(p) && Number(fs.readFileSync(p, "utf8").split("\n")[0]);
    }, "browser DevTools port");
    const page = await waitFor(async () => {
      const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      return pages.find((p) => p.type === "page" && p.url === url && p.webSocketDebuggerUrl);
    }, "fixture browser tab");
    cdp = await connect(page.webSocketDebuggerUrl);
    const result = await waitFor(async () => {
      const response = await cdp.send("Runtime.evaluate", {
        expression: "window.__accountBrowserResult || null", returnByValue: true,
      });
      return response?.result?.value;
    }, "browser fixture result", 30000);
    for (const label of result.cases ?? []) console.log("ok - chromium: " + label);
    assert.equal(result.ok, true, result.error || JSON.stringify(result));
    assert.equal(result.cases.length, 7);
    console.log("Chromium AccountRouting behavioral checks: " + result.cases.length);
    console.log("Browser evidence: fake account/Drive calls only; actual React component; synthetic visibility event.");
  } catch (e) {
    console.error(chromeLogs);
    throw e;
  } finally {
    cdp?.close();
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([new Promise((resolve) => child.once("exit", resolve)), sleep(1200)]);
    }
    if (server) await new Promise((resolve) => server.close(resolve));
    await removeBrowserFixture(tmp);
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });

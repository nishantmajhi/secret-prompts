#!/usr/bin/env node
/*
 * The page, in a real Chrome.
 *
 * The node suite proves the decisions. This opens the real page in headless
 * Chrome and works it through the DevTools protocol the way a visitor would
 * -- typing with real key input, clicking with real mouse events, reading the
 * real clipboard -- to check what only a browser can show: that Argon2id runs
 * as WebAssembly and Web Crypto decrypts, from a file:// URL and served; that
 * the lock holds across a reload; that a page which is not a secure context
 * says so instead of failing silently; that the fonts load; and that nothing
 * is fetched from anywhere else.
 *
 * It runs against a copy of the site with a vault of its own, sealed with the
 * real Argon2id settings from passwords this file knows, so it needs neither
 * prompts.txt nor the real passwords.
 *
 * No dependency: the server is Node's http module, and Chrome is driven with
 * Node's own WebSocket and fetch. It prints SKIP and exits 0 if no Chrome is
 * found, which is why it is not part of `npm test` -- a skip there would read
 * as a pass.
 */

"use strict";

const { spawn } = require("node:child_process");
const { createServer } = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const SP = require("../../secret.js");
const { renderVault } = require("../../build-vault.js");

const ROOT = path.resolve(__dirname, "..", "..");
const LAN_HOST = "lan.test";
const SITE_FILES = ["index.html", "secret.js", "favicon.ico", "fonts", "vendor"];

const ITEMS = [
  { password: "first passphrase", prompt: "The first prompt.\n\n- with a list\n- and “quotes” – and a dash" },
  { password: "Zweite Passphrase äöü", prompt: "The second prompt." },
];

const CHROME_CANDIDATES = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe"),
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A copy of the site with a vault sealed from ITEMS. */
async function makeSite() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "secret-prompts-site-"));
  for (const f of SITE_FILES) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  fs.writeFileSync(path.join(dir, "vault.js"), renderVault(await SP.seal(ITEMS)));
  return dir;
}

/* --------------------------------------------------------------- serving --- */

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

class SiteServer {
  constructor(dir) {
    this.dir = dir;
    this.port = 0;
  }

  handle(req, res) {
    let rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname).replace(/^\/+/, "");
    if (rel === "" || rel.endsWith("/")) rel += "index.html";
    const file = path.resolve(this.dir, rel);
    if (!file.startsWith(path.resolve(this.dir) + path.sep)) {
      res.writeHead(403).end("no");
      return;
    }
    try {
      const body = fs.readFileSync(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    }
  }

  start() {
    this.server = createServer((req, res) => this.handle(req, res));
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.port = this.server.address().port;
        resolve();
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      this.server.close(() => resolve());
      this.server.closeAllConnections();
    });
  }

  url(p = "index.html", host = "127.0.0.1") {
    return `http://${host}:${this.port}/${p}`;
  }

  fileUrl(p = "index.html") {
    return pathToFileURL(path.join(this.dir, p)).href;
  }
}

/* ---------------------------------------------------------------- chrome --- */

function findChrome() {
  return CHROME_CANDIDATES.find((c) => {
    try {
      return fs.existsSync(c);
    } catch {
      return false;
    }
  });
}

function removeDir(dir) {
  for (let i = 0; i < 20; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      /* Chrome still holds the profile for a moment after exit */
    }
    const until = Date.now() + 100;
    while (Date.now() < until) {
      /* synchronous back-off; called from a finally */
    }
  }
}

async function launchChrome(chrome) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "secret-prompts-chrome-"));
  const child = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-component-update",
      `--host-resolver-rules=MAP ${LAN_HOST} 127.0.0.1`,
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  child.stderr.resume();

  const portFile = path.join(profile, "DevToolsActivePort");
  let port = 0;
  for (const deadline = Date.now() + 30000; Date.now() < deadline && !port; await sleep(50)) {
    if (child.exitCode !== null) throw new Error(`Chrome exited with ${child.exitCode} before listening`);
    try {
      port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]) || 0;
    } catch {
      /* not written yet */
    }
  }
  if (!port) throw new Error("Chrome never wrote DevToolsActivePort");

  let wsUrl = null;
  for (const deadline = Date.now() + 30000; Date.now() < deadline && !wsUrl; await sleep(50)) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) throw new Error("no debuggable page target appeared");

  const page = new Page(wsUrl);
  await page.open();
  await page.send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await page.send("Page.bringToFront");
  return {
    page,
    close() {
      page.close();
      child.kill();
      removeDir(profile);
    },
  };
}

/*
 * A page target driven over the DevTools protocol. Requests to the local
 * server and to file:// are let through; anything else is refused and
 * recorded.
 */
class Page {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    this.refused = [];
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener("open", async () => {
        try {
          await this.send("Runtime.enable");
          await this.send("Page.enable");
          await this.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
          resolve();
        } catch (e) {
          reject(e);
        }
      });
      this.ws.addEventListener("error", () => reject(new Error("the DevTools websocket errored")));
      this.ws.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message));
          else res(msg.result);
        } else if (msg.method === "Runtime.exceptionThrown") {
          const d = msg.params.exceptionDetails;
          this.exceptions.push(`${d.text} ${(d.exception && d.exception.description) || ""}`.trim());
        } else if (msg.method === "Fetch.requestPaused") {
          this.route(msg.params).catch(() => {
            /* the page navigated away mid-request */
          });
        }
      });
    });
  }

  async route({ requestId, request }) {
    const url = new URL(request.url);
    if (url.protocol === "file:" || url.hostname === "127.0.0.1" || url.hostname === LAN_HOST) {
      return this.send("Fetch.continueRequest", { requestId });
    }
    this.refused.push(request.url);
    return this.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
  }

  send(method, params = {}) {
    return new Promise((res, rej) => {
      const id = this.nextId++;
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const out = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (out.exceptionDetails) {
      const d = out.exceptionDetails;
      throw new Error(`in page: ${(d.exception && d.exception.description) || d.text}`);
    }
    return out.result.value;
  }

  async goto(url) {
    await this.send("Page.navigate", { url });
    await this.waitFor(`document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`);
  }

  async waitFor(expression, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
      try {
        if (await this.eval(expression)) return;
      } catch (e) {
        last = e; // mid-navigation, the context can vanish under an evaluate
      }
      await sleep(50);
    }
    throw new Error(`timed out waiting for: ${expression}${last ? ` (last error: ${last.message})` : ""}`);
  }

  async click([x, y]) {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
  }

  async typeText(text) {
    for (const ch of text) await this.send("Input.insertText", { text: ch });
  }

  async pressEnter() {
    for (const type of ["keyDown", "keyUp"]) {
      await this.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
    }
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* already closed */
    }
  }
}

/* --------------------------------------------------------- page helpers --- */

const js = JSON.stringify;

const centre = (sel) =>
  `(() => { const el = document.querySelector(${js(sel)}); if (!el) throw new Error("no " + ${js(sel)});
     el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`;

function expectEqual(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: expected ${js(expected)}, got ${js(actual)}`);
}

function expect(condition, what) {
  if (!condition) throw new Error(what);
}

async function open(page, url) {
  await page.goto("about:blank");
  page.exceptions.length = 0;
  page.refused.length = 0;
  await page.goto(url);
}

const statusText = (page) => page.eval(`document.getElementById("status").textContent`);
const shown = (page) => page.eval(`document.getElementById("prompt-card").hidden ? null : document.getElementById("prompt-area").value`);
const locked = (page) => page.eval(`document.getElementById("unlock-btn").disabled && document.getElementById("password").disabled`);

/* Type a password into the box, a key at a time, and submit it. */
async function attempt(page, password, { enter = false } = {}) {
  await page.eval(`(() => { const el = document.getElementById("password"); el.focus(); el.value = ""; })()`);
  await page.typeText(password);
  if (enter) await page.pressEnter();
  else await page.click(await page.eval(centre("#unlock-btn")));
  await page.waitFor(`document.getElementById("status").textContent !== "Checking…"`);
}

async function clearAttempts(page) {
  await page.eval(`localStorage.clear()`);
}

async function faces(page) {
  return page.eval(`(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, ""));
  })()`);
}

function expectClean(page, where) {
  expectEqual(page.exceptions.length, 0, `${where}: exceptions ${js(page.exceptions)}`);
  expectEqual(page.refused.length, 0, `${where}: requests off the machine ${js(page.refused)}`);
}

/* ---------------------------------------------------------------- checks --- */

function checks(server) {
  return [
    [
      "from file://, each password opens its prompt and a wrong one opens nothing",
      async (page) => {
        await open(page, server.fileUrl());
        await clearAttempts(page);
        await open(page, server.fileUrl());
        expectEqual(await shown(page), null, "before any password");
        await attempt(page, "first passphrase ");
        expectEqual(await statusText(page), "Wrong password.", "status after a near miss");
        expectEqual(await shown(page), null, "after a near miss");
        await attempt(page, ITEMS[0].password, { enter: true });
        expectEqual(await shown(page), ITEMS[0].prompt, "first prompt");
        expectEqual(await page.eval(`document.getElementById("password").value`), "", "the box is cleared");
        await attempt(page, ITEMS[1].password);
        expectEqual(await shown(page), ITEMS[1].prompt, "second prompt");
        expectClean(page, "file://");
      },
    ],
    [
      "the plant follows the box: a seed and a leaf per character, and a scene per outcome",
      async (page) => {
        await open(page, server.url());
        await clearAttempts(page);
        await open(page, server.url());
        const count = () =>
          page.eval(`[document.getElementById("seeds").children.length,
                      document.querySelectorAll(".plant .lf.on").length,
                      document.body.dataset.state || "idle"]`);
        expectEqual(js(await count()), js([0, 2, "idle"]), "before typing");
        await page.eval(`document.getElementById("password").focus()`);
        await page.typeText("abcd");
        expectEqual(js(await count()), js([4, 6, "idle"]), "after four characters");
        await page.typeText("x".repeat(20));
        expectEqual(js((await count()).slice(0, 2)), js([24, 11]), "leaves stop at the last one");

        await attempt(page, "nope");
        expectEqual(js(await count()), js([0, 2, "error"]), "after a miss the box is empty and a leaf falls");
        expect(await page.eval(`document.getElementById("status").classList.contains("toast")`), "the miss shows as a toast");
        await page.waitFor(`document.body.dataset.state === "idle"`, 5000);
        await page.waitFor(`document.getElementById("status").textContent === ""`, 6000);

        await attempt(page, ITEMS[0].password);
        expectEqual(await page.eval(`document.body.dataset.state`), "open", "an opened prompt");
        await page.click(await page.eval(centre("#lock-btn")));
        expectEqual(await page.eval(`document.body.dataset.state`), "idle", "after Lock");

        await attempt(page, "two");
        await attempt(page, "three");
        expect(await locked(page), "locked after three misses");
        expectEqual(await page.eval(`document.body.dataset.state`), "locked", "during a lock");
        expectClean(page, "plant");
      },
    ],
    [
      "Lock hides and empties the prompt",
      async (page) => {
        await open(page, server.url());
        await clearAttempts(page);
        await attempt(page, ITEMS[0].password);
        await page.click(await page.eval(centre("#lock-btn")));
        expectEqual(await shown(page), null, "after Lock");
        expectEqual(await page.eval(`document.getElementById("prompt-area").value`), "", "textarea after Lock");
      },
    ],
    [
      "a wrong password hides a prompt that was showing",
      async (page) => {
        await open(page, server.url());
        await clearAttempts(page);
        await attempt(page, ITEMS[0].password);
        await attempt(page, "nope");
        expectEqual(await shown(page), null, "after a wrong password");
      },
    ],
    [
      "Copy prompt puts the exact prompt on the clipboard",
      async (page) => {
        await open(page, server.url());
        await clearAttempts(page);
        await page.eval(`navigator.clipboard.writeText("nothing copied yet")`);
        await attempt(page, ITEMS[0].password);
        await page.click(await page.eval(centre("#copy-btn")));
        await page.waitFor(`document.getElementById("copy-btn").textContent === "Copied!"`);
        const clip = (await page.eval(`navigator.clipboard.readText()`)).replace(/\r\n/g, "\n");
        expectEqual(clip, ITEMS[0].prompt, "clipboard");
      },
    ],
    [
      "the third wrong password locks the form, and the lock survives a reload",
      async (page) => {
        await open(page, server.url());
        await clearAttempts(page);
        await attempt(page, "one");
        await attempt(page, "two");
        expect(!(await locked(page)), "locked after two");
        await attempt(page, "three");
        expect(await locked(page), "not locked after three");
        const msg = await statusText(page);
        expect(/^Too many wrong passwords\. Try again in 0:(30|29)\.$/.test(msg), `lock message: ${js(msg)}`);

        await open(page, server.url());
        expect(await locked(page), "not locked after a reload");
        // A submit that gets past the disabled controls still opens nothing.
        await page.eval(`(() => { const i = document.getElementById("password"); i.disabled = false; i.value = ${js(ITEMS[0].password)};
          document.getElementById("unlock-form").requestSubmit(); })()`);
        await sleep(2500);
        expectEqual(await shown(page), null, "a submit during the lock");
        expect(/^Too many wrong passwords/.test(await statusText(page)), "still says locked");
      },
    ],
    [
      "when the lock runs out the form comes back, and the next miss locks for a minute",
      async (page) => {
        await open(page, server.url());
        const now = Date.now();
        await page.eval(`localStorage.setItem("secret-prompts:attempts", ${js(JSON.stringify({ failures: 3, last: now, until: now + 1500 }))})`);
        await open(page, server.url());
        expect(await locked(page), "locked while the time remains");
        await page.waitFor(`!document.getElementById("unlock-btn").disabled`, 5000);
        expectEqual(await statusText(page), "", "status once unlocked");
        await attempt(page, "four");
        const msg = await statusText(page);
        expect(/^Too many wrong passwords\. Try again in (1:00|0:59)\.$/.test(msg), `second lock: ${js(msg)}`);
        await clearAttempts(page);
      },
    ],
    [
      "a page that is not a secure context says it needs HTTPS",
      async (page) => {
        await open(page, server.url("index.html", LAN_HOST));
        await clearAttempts(page);
        expectEqual(await page.eval("isSecureContext"), false, "isSecureContext");
        await attempt(page, ITEMS[0].password);
        expectEqual(await shown(page), null, "prompt");
        expect(/needs a secure connection/.test(await statusText(page)), `status: ${js(await statusText(page))}`);
        expect(!(await locked(page)), "the form is usable again");
        expectEqual(await page.eval(`localStorage.getItem("secret-prompts:attempts")`), null, "not counted as a wrong password");
        expectClean(page, LAN_HOST);
      },
    ],
    [
      "the fonts load, served and from file://, with nothing fetched from elsewhere",
      async (page) => {
        for (const url of [server.url(), server.fileUrl()]) {
          await open(page, url);
          const list = await faces(page);
          expect(list.includes("DM Sans") && list.includes("DM Mono"), `${url}: fonts ${js(list)}`);
          expectClean(page, url);
        }
      },
    ],
  ];
}

/* ------------------------------------------------------------------ main --- */

async function main() {
  const chrome = findChrome();
  if (!chrome) {
    console.log("SKIP: no Chrome or Edge found (set CHROME to its path)");
    return 0;
  }
  const dir = await makeSite();
  const server = new SiteServer(dir);
  await server.start();
  const browser = await launchChrome(chrome);
  let failed = 0;
  try {
    for (const [name, run] of checks(server)) {
      try {
        await run(browser.page);
        console.log(`ok   ${name}`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${e.message}`);
      }
    }
  } finally {
    browser.close();
    await server.stop();
    removeDir(dir);
  }
  const total = checks(server).length;
  console.log(`\n${total - failed} of ${total} passed`);
  return failed ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);

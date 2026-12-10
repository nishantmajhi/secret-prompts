"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const SP = require("../secret.js");
const { parseSource } = require("../build-vault.js");

const ROOT = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const html = read("index.html");
const SOURCE = path.join(ROOT, "prompts.txt");

function loadVault() {
  const ctx = { module: undefined };
  vm.runInNewContext(read("vault.js"), ctx);
  return ctx.VAULT;
}

test("the page loads the library, then the logic, then the vault", () => {
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["vendor/hash-wasm/argon2.umd.min.js", "secret.js", "vault.js"]);
});

test("every file the page names exists, and none is on another origin", () => {
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  // fonts.css names the Google Fonts URL it was copied from, in a comment.
  const css = read("fonts/fonts.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const fontRefs = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => "fonts/" + m[1].replace(/["']/g, ""));
  for (const ref of [...refs, ...fontRefs]) {
    assert.doesNotMatch(ref, /^[a-z]+:|^\/\//i, ref);
    assert.ok(fs.existsSync(path.join(ROOT, ref)), `${ref} is missing`);
  }
  assert.doesNotMatch(html + css + read("secret.js"), /https?:\/\//);
});

test("the page asks not to be indexed", () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
});

// A private site: crawlers are turned away at the door, and nothing lists
// the page or previews it.
test("robots.txt disallows everything, and there is no sitemap or link card", () => {
  assert.match(read("robots.txt"), /^User-agent: \*\r?\nDisallow: \/\r?\n?$/);
  assert.ok(!fs.existsSync(path.join(ROOT, "sitemap.xml")));
  assert.doesNotMatch(html, /property="og:|name="twitter:|rel="canonical"/);
});

test("the vendored hash-wasm is the installed one, with its licence", (t) => {
  const installed = path.join(ROOT, "node_modules/hash-wasm/dist/argon2.umd.min.js");
  assert.match(read("vendor/hash-wasm/LICENSE"), /MIT License/);
  if (!fs.existsSync(installed)) return t.skip("npm install has not been run");
  assert.equal(read("vendor/hash-wasm/argon2.umd.min.js"), fs.readFileSync(installed, "utf8"));
});

test("the plain-text source is git-ignored", (t) => {
  let out;
  try {
    out = execFileSync("git", ["check-ignore", "prompts.txt"], { cwd: ROOT, encoding: "utf8" });
  } catch (e) {
    if (e.status === 1) assert.fail("prompts.txt is not ignored");
    return t.skip("git is not available");
  }
  assert.equal(out.trim(), "prompts.txt");
  const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n");
  assert.ok(!tracked.includes("prompts.txt"), "prompts.txt is tracked");
});

test("the published vault uses the real Argon2id settings", () => {
  const vault = loadVault();
  assert.equal(vault.v, SP.VERSION);
  assert.equal(vault.kdf.alg, "argon2id");
  assert.deepEqual({ m: vault.kdf.m, t: vault.kdf.t, p: vault.kdf.p }, SP.DEFAULT_KDF);
  assert.equal(SP.fromBase64(vault.kdf.salt).length, 16);
  assert.ok(vault.entries.length > 0);
});

test("the published vault matches the source and gives none of it away", async (t) => {
  if (!fs.existsSync(SOURCE)) return t.skip("prompts.txt is not present here");
  const items = parseSource(fs.readFileSync(SOURCE, "utf8"));
  const vault = loadVault();
  const text = read("vault.js");
  assert.equal(vault.entries.length, items.length, "vault.js is out of date: run npm run build");
  for (const item of items) {
    assert.ok(!text.includes(item.password), `line ${item.line}: password in vault.js`);
    for (const line of item.prompt.split("\n")) {
      if (line.trim().length >= 12) assert.ok(!text.includes(line.trim()), `line ${item.line}: prompt text in vault.js`);
    }
    assert.equal(await SP.unlock(vault, item.password), item.prompt, `line ${item.line}: vault.js is out of date`);
  }
});

test("the page does not bounce when scrolled past its ends", () => {
  assert.match(html, /html,\s*body\s*\{\s*overscroll-behavior:\s*none;/);
});

test("the README and Pages workflow name the demo on the nishantmajhi account", () => {
  const SITE = "https://nishantmajhi.github.io/secret-prompts/";
  for (const file of ["README.md", ".github/workflows/pages.yml"]) {
    const urls = read(file).match(/https:\/\/[\w.-]+\.github\.io\/[^\s"'<>)`]*/g) || [];
    assert.ok(urls.length > 0, `${file} names no Pages URL`);
    for (const url of urls) assert.ok(url.startsWith(SITE), `${file}: ${url}`);
  }
});

// The Pages workflow uploads a hand-picked list, so a file the page starts
// to need, or a secret that starts to be listed, shows up here first.
test("the Pages workflow uploads every file the page needs, and no source", () => {
  const yml = read(".github/workflows/pages.yml");
  const staged = yml.match(/cp -r (.+) _site\//)[1].split(/\s+/);
  const needed = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1].split("/")[0]);
  for (const ref of new Set(needed)) assert.ok(staged.includes(ref), `${ref} is not uploaded`);
  for (const f of staged) assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is missing`);
  for (const f of ["prompts.txt", "prompts.example.txt", "build-vault.js", "tests", "node_modules", "."]) {
    assert.ok(!staged.includes(f), `${f} would be published`);
  }
});

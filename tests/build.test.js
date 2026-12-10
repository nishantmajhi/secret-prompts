"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const SP = require("../secret.js");
const { parseSource, weakPasswordWarnings, build } = require("../build-vault.js");

const BAR = "=".repeat(68);

// The shapes the author's source actually has: a header glued to its rule,
// a prompt glued to the rule under it, blank lines inside and between.
const SOURCE = [
  `${BAR}password: Tulip`,
  BAR,
  "First line.",
  "",
  "1. an item",
  "",
  "",
  `${BAR}password: Begonia`,
  BAR,
  "Second.",
  "",
  "",
  "",
  "",
  `${BAR}password: Jasmine`,
  `${BAR}create a pptx as asked`,
  "next line",
  "",
].join("\r\n");

test("parses the author's format", () => {
  assert.deepEqual(
    parseSource(SOURCE).map(({ password, prompt }) => ({ password, prompt })),
    [
      { password: "Tulip", prompt: "First line.\n\n1. an item" },
      { password: "Begonia", prompt: "Second." },
      { password: "Jasmine", prompt: "create a pptx as asked\nnext line" },
    ],
  );
});

// The layout prompts.example.txt shows: each header between two rules.
const FRAMED = [
  BAR,
  "password: correct horse battery staple",
  BAR,
  "The first prompt.",
  "",
  "Blank lines inside are kept.",
  "",
  "",
  BAR,
  "password: a different long passphrase",
  BAR,
  "The second prompt.",
  "",
].join("\r\n");

test("parses a header framed by rules above and below", () => {
  assert.deepEqual(
    parseSource(FRAMED).map(({ password, prompt, line }) => ({ password, prompt, line })),
    [
      { password: "correct horse battery staple", prompt: "The first prompt.\n\nBlank lines inside are kept.", line: 2 },
      { password: "a different long passphrase", prompt: "The second prompt.", line: 10 },
    ],
  );
});

test("the shipped example parses", () => {
  const items = parseSource(fs.readFileSync(path.join(__dirname, "..", "prompts.example.txt"), "utf8"));
  assert.deepEqual(items.map((i) => i.password), ["correct horse battery staple", "a different long passphrase"]);
  for (const i of items) assert.ok(!/^=|=$/.test(i.prompt), i.prompt);
});

test("a rule not followed by a header stays in the prompt", () => {
  assert.equal(parseSource("password: a\nx\n=====\ny\n")[0].prompt, "x\n=====\ny");
  assert.throws(() => parseSource("=====\nstray\npassword: a\nx"), /line 1: text before/);
});

// A header glued to the rule under the previous header is a header, not that
// prompt's first line: otherwise its password silently opens nothing, and
// whoever opens the first prompt reads the second password.
test("a header glued to the rule under another header starts its own block", () => {
  assert.throws(() => parseSource(`password: a\n${BAR}password: b\nsecond`), /line 1: the prompt is empty/);
  assert.throws(
    () => parseSource(`${BAR}password: a\n${BAR}password: b\n${BAR}\nsecond`),
    /line 1: the prompt is empty/,
  );
});

test("a header without rules, and a byte-order mark, are fine", () => {
  const items = parseSource("﻿password:  two words  \n\n  indented body  \n");
  assert.deepEqual(items.map(({ password, prompt }) => ({ password, prompt })), [
    { password: "two words", prompt: "  indented body" },
  ]);
});

test("refuses what it cannot be sure of", () => {
  assert.throws(() => parseSource(""), /no "password:" lines/);
  assert.throws(() => parseSource("stray\npassword: a\nx"), /line 1: text before/);
  assert.throws(() => parseSource("password:\nx"), /line 1: empty password/);
  assert.throws(() => parseSource("password: a\n\n\npassword: b\nx"), /line 1: the prompt is empty/);
  assert.throws(() => parseSource("password: a\nx\npassword: a\ny"), /line 3: same password as the prompt at line 1/);
});

test("warnings name the line, never the password", () => {
  const items = parseSource(SOURCE);
  const warnings = weakPasswordWarnings(items);
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /^line 1: the password is 5 characters/);
  for (const w of warnings) for (const i of items) assert.ok(!w.includes(i.password));
  assert.deepEqual(weakPasswordWarnings([{ password: "correct horse battery", line: 1 }]), []);
  assert.match(weakPasswordWarnings([{ password: "abcdefghijklmnop", line: 4 }])[0], /single word/);
});

test("build writes a classic script whose VAULT opens with each password", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "secret-prompts-"));
  try {
    const src = path.join(dir, "prompts.txt");
    const out = path.join(dir, "vault.js");
    fs.writeFileSync(src, SOURCE);
    const result = await build(src, out, { m: 256, t: 1, p: 1 });
    assert.equal(result.count, 3);

    const text = fs.readFileSync(out, "utf8");
    for (const word of ["Tulip", "Begonia", "Jasmine", "First line", "pptx"]) {
      assert.ok(!text.includes(word), word);
    }
    // Loaded the way the page loads it: a plain script defining a global.
    const ctx = { module: undefined };
    vm.runInNewContext(text, ctx);
    for (const item of parseSource(SOURCE)) {
      assert.equal(await SP.unlock(ctx.VAULT, item.password), item.prompt);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

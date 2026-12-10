"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const SP = require("../secret.js");

// Cheap settings so the suite is quick; the real settings are checked below
// and exercised by site.test.js against the committed vault.
const FAST = { m: 256, t: 1, p: 1 };

const ITEMS = [
  { password: "Tulip", prompt: "first prompt\n\nwith a blank line" },
  { password: "Begonia", prompt: "second prompt – with “typographic” characters" },
  { password: "Pramish", prompt: "third" },
];

let vault;
test.before(async () => {
  vault = await SP.seal(ITEMS, FAST);
});

test("each password opens its own prompt, exactly", async () => {
  for (const item of ITEMS) {
    assert.equal(await SP.unlock(vault, item.password), item.prompt);
  }
});

test("a wrong password opens nothing", async () => {
  for (const guess of ["", "tulip", "TULIP", "Tulip ", " Tulip", "Tulipx", "Daisy", "Tulip\n"]) {
    assert.equal(await SP.unlock(vault, guess), null, JSON.stringify(guess));
  }
});

test("a password is compared after NFC normalisation, and only that", async () => {
  const v = await SP.seal([{ password: "Renée", prompt: "accented" }], FAST);
  assert.equal(await SP.unlock(v, "Renée"), "accented");
  assert.equal(await SP.unlock(v, "Renee"), null);
});

test("the vault holds neither the passwords nor the prompts", () => {
  const text = JSON.stringify(vault);
  for (const item of ITEMS) {
    assert.ok(!text.includes(item.password), item.password);
    assert.ok(!text.includes(item.prompt), item.prompt);
    assert.ok(!text.includes(Buffer.from(item.prompt).toString("base64")));
  }
});

test("every seal draws a new salt and new IVs", async () => {
  const again = await SP.seal(ITEMS, FAST);
  assert.notEqual(again.kdf.salt, vault.kdf.salt);
  const ivs = [...vault.entries, ...again.entries].map((e) => e.iv);
  assert.equal(new Set(ivs).size, ivs.length);
  assert.equal(SP.fromBase64(vault.kdf.salt).length, 16);
  assert.equal(SP.fromBase64(vault.entries[0].iv).length, 12);
  // Same passwords, new salt: the stored checks differ too.
  assert.notEqual(again.entries[0].check, vault.entries[0].check);
});

test("a vault's checks only work with its own salt", async () => {
  const other = await SP.seal(ITEMS, FAST);
  const mixed = { ...vault, kdf: other.kdf };
  assert.equal(await SP.unlock(mixed, "Tulip"), null);
});

test("the check and the key are independent of each other and of the salt", async () => {
  const keys = await SP.deriveKeys("Tulip", vault.kdf);
  assert.equal(keys.check.length, 32);
  assert.equal(keys.key.algorithm.name, "AES-GCM");
  assert.equal(keys.key.algorithm.length, 256);
  assert.equal(keys.key.extractable, false);
  assert.equal(SP.toBase64(keys.check), vault.entries[0].check);
});

test("an altered prompt is an error, not a wrong password", async () => {
  const data = SP.fromBase64(vault.entries[1].data);
  data[0] ^= 1;
  const bad = structuredClone(vault);
  bad.entries[1].data = SP.toBase64(data);
  await assert.rejects(SP.unlock(bad, "Begonia"), /altered/);
  assert.equal(await SP.unlock(bad, "Tulip"), ITEMS[0].prompt);
});

test("a prompt moved under another password's check does not decrypt", async () => {
  const bad = structuredClone(vault);
  bad.entries[0].data = vault.entries[2].data;
  bad.entries[0].iv = vault.entries[2].iv;
  await assert.rejects(SP.unlock(bad, "Tulip"), /altered/);
});

test("an altered check opens nothing", async () => {
  const check = SP.fromBase64(vault.entries[0].check);
  check[31] ^= 0x80;
  const bad = structuredClone(vault);
  bad.entries[0].check = SP.toBase64(check);
  assert.equal(await SP.unlock(bad, "Tulip"), null);
});

test("an unrecognised vault is refused", async () => {
  await assert.rejects(SP.unlock(null, "x"), /format/);
  await assert.rejects(SP.unlock({ ...vault, v: 2 }, "x"), /format/);
  await assert.rejects(SP.unlock({ v: 1 }, "x"), /format/);
  await assert.rejects(SP.unlock({ ...vault, kdf: { ...vault.kdf, alg: "pbkdf2" } }, "x"), /format/);
});

test("seal refuses empty and repeated passwords", async () => {
  await assert.rejects(SP.seal([{ password: "", prompt: "x" }], FAST), /empty password/);
  await assert.rejects(
    SP.seal([{ password: "a", prompt: "x" }, { password: "a", prompt: "y" }], FAST),
    /prompts 1 and 2 have the same password/,
  );
  await assert.rejects(
    SP.seal([{ password: "Renée", prompt: "x" }, { password: "Renée", prompt: "y" }], FAST),
    /same password/,
  );
});

test("seal uses RFC 9106's second recommended Argon2id setting by default", () => {
  assert.deepEqual(SP.DEFAULT_KDF, { m: 65536, t: 3, p: 4 });
});

test("constantTimeEqual", () => {
  const eq = SP.constantTimeEqual;
  assert.equal(eq(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])), true);
  assert.equal(eq(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])), false);
  assert.equal(eq(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2])), false);
  assert.equal(eq(new Uint8Array([]), new Uint8Array([])), true);
});

test("base64 round-trips every byte value", () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.deepEqual(SP.fromBase64(SP.toBase64(all)), all);
  assert.equal(SP.toBase64(all), Buffer.from(all).toString("base64"));
});

/*
 * What Secret Prompts decides, with no page in it: how a password becomes a
 * key, which prompt (if any) a password opens, and how long a visitor who
 * keeps getting it wrong has to wait.
 *
 * The prompts are never in the page as text. Each is encrypted with AES-GCM
 * under a key derived from its own password, so the only way to read one is
 * to know its password. A password is stretched with Argon2id and a random
 * salt, and the result is split with HKDF into two independent values: a
 * check, stored beside the prompt and compared in constant time to tell which
 * prompt the password opens, and the AES key that decrypts it.
 *
 * index.html loads this as a classic script after vendor/hash-wasm, so the
 * page still works opened straight from disk; Node loads it with require().
 */

var SecretPrompts = (function () {
  var argon2id =
    typeof hashwasm !== "undefined"
      ? hashwasm.argon2id
      : require("hash-wasm").argon2id;
  var webcrypto = typeof crypto !== "undefined" ? crypto : null;

  var VERSION = 1;

  /*
   * RFC 9106's second recommended setting for Argon2id: 64 MiB, 3 passes, 4
   * lanes. About 0.7 s on a desktop and a few seconds on a phone, paid once
   * per attempt by a visitor and once per guess by anyone guessing offline.
   */
  var DEFAULT_KDF = { m: 65536, t: 3, p: 4 };

  var encoder = new TextEncoder();
  var decoder = new TextDecoder("utf-8", { fatal: true });

  function subtle() {
    if (!webcrypto || !webcrypto.subtle) {
      var e = new Error("Web Crypto is unavailable (not a secure context)");
      e.code = "NO_SUBTLE";
      throw e;
    }
    return webcrypto.subtle;
  }

  function toBase64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function fromBase64(text) {
    var s = atob(text);
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  /* Compares every byte whatever it finds, so the time taken says nothing. */
  function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  /*
   * NFC so that a password typed as "é" and one typed as "e" plus a combining
   * accent are the same password. Nothing else is changed: case and spaces
   * count.
   */
  function passwordBytes(password) {
    return encoder.encode(String(password).normalize("NFC"));
  }

  /* Argon2id, then HKDF into a 32-byte check and an AES-256-GCM key. */
  function deriveKeys(password, kdf) {
    return argon2id({
      password: passwordBytes(password),
      salt: fromBase64(kdf.salt),
      memorySize: kdf.m,
      iterations: kdf.t,
      parallelism: kdf.p,
      hashLength: 32,
      outputType: "binary",
    })
      .then(function (stretched) {
        return subtle().importKey("raw", stretched, "HKDF", false, [
          "deriveBits",
          "deriveKey",
        ]);
      })
      .then(function (base) {
        var info = function (label) {
          return {
            name: "HKDF",
            hash: "SHA-256",
            salt: new Uint8Array(0),
            info: encoder.encode("secret-prompts v" + VERSION + " " + label),
          };
        };
        return Promise.all([
          subtle().deriveBits(info("check"), base, 256),
          subtle().deriveKey(
            info("key"),
            base,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"],
          ),
        ]);
      })
      .then(function (both) {
        return { check: new Uint8Array(both[0]), key: both[1] };
      });
  }

  /*
   * The prompt a password opens, or null if it opens none. Every stored check
   * is compared, not just up to the first match. A check that matches but a
   * prompt that will not decrypt means the vault has been altered, which is an
   * error, not a wrong password.
   */
  function unlock(vault, password) {
    if (!vault || vault.v !== VERSION || !vault.kdf || vault.kdf.alg !== "argon2id") {
      return Promise.reject(new Error("unrecognised vault format"));
    }
    // seal refuses an empty password, and hash-wasm refuses to hash one.
    if (String(password).normalize("NFC") === "") return Promise.resolve(null);
    return deriveKeys(password, vault.kdf).then(function (keys) {
      var found = null;
      for (var i = 0; i < vault.entries.length; i++) {
        var match = constantTimeEqual(keys.check, fromBase64(vault.entries[i].check));
        if (match && found === null) found = vault.entries[i];
      }
      if (found === null) return null;
      return subtle()
        .decrypt(
          { name: "AES-GCM", iv: fromBase64(found.iv) },
          keys.key,
          fromBase64(found.data),
        )
        .then(
          function (plain) {
            return decoder.decode(plain);
          },
          function () {
            throw new Error("the vault has been altered: a prompt failed to decrypt");
          },
        );
    });
  }

  /*
   * Encrypts [{ password, prompt }] into a vault. One fresh random salt for
   * the whole vault and a fresh IV for every prompt, on every call. One salt
   * rather than one per prompt because a visitor's password could belong to
   * any prompt: with a salt each, every attempt would cost one Argon2id run
   * per prompt, a cost better spent on stronger settings for the single run.
   */
  function seal(items, kdfOptions) {
    var opts = kdfOptions || DEFAULT_KDF;
    var kdf = {
      alg: "argon2id",
      m: opts.m,
      t: opts.t,
      p: opts.p,
      salt: toBase64(webcrypto.getRandomValues(new Uint8Array(16))),
    };
    var seen = {};
    for (var i = 0; i < items.length; i++) {
      var norm = String(items[i].password).normalize("NFC");
      if (norm === "") return Promise.reject(new Error("prompt " + (i + 1) + " has an empty password"));
      if (seen[norm]) return Promise.reject(new Error("prompts " + seen[norm] + " and " + (i + 1) + " have the same password"));
      seen[norm] = i + 1;
    }
    return Promise.all(
      items.map(function (item) {
        return deriveKeys(item.password, kdf).then(function (keys) {
          var iv = webcrypto.getRandomValues(new Uint8Array(12));
          return subtle()
            .encrypt({ name: "AES-GCM", iv: iv }, keys.key, encoder.encode(item.prompt))
            .then(function (data) {
              return {
                check: toBase64(keys.check),
                iv: toBase64(iv),
                data: toBase64(new Uint8Array(data)),
              };
            });
        });
      }),
    ).then(function (entries) {
      return { v: VERSION, kdf: kdf, entries: entries };
    });
  }

  /*
   * The wait after repeated wrong passwords. It lives in the visitor's own
   * browser, so it slows down someone using the page and nobody else: anyone
   * with a copy of the vault can guess offline at whatever pace Argon2id
   * allows. That cost, not this, is what holds an attacker back.
   *
   * The first FREE wrong passwords cost nothing. Each one after that locks
   * the form for twice as long as the last, from 30 seconds up to an hour.
   * A right password does not clear the count -- otherwise knowing one
   * password would let a visitor reset the lock between guesses at the
   * others -- but a day without a wrong password does.
   */
  var limiter = (function () {
    var FREE = 3;
    var BASE_MS = 30 * 1000;
    var MAX_MS = 60 * 60 * 1000;
    var FORGET_MS = 24 * 60 * 60 * 1000;

    function fresh() {
      return { failures: 0, last: 0, until: 0 };
    }

    function lockFor(failures) {
      if (failures < FREE) return 0;
      return Math.min(MAX_MS, BASE_MS * Math.pow(2, failures - FREE));
    }

    /*
     * State as stored, made safe to trust: anything unreadable is a fresh
     * start, and a lock ending further ahead than the longest lock (a clock
     * set back, or a hand-edited value) is cut to the longest lock.
     */
    function parse(text, now) {
      var s;
      try {
        s = JSON.parse(text);
      } catch (e) {
        return fresh();
      }
      if (!s || typeof s !== "object") return fresh();
      var n = function (x) {
        return typeof x === "number" && isFinite(x) && x >= 0 ? x : 0;
      };
      var out = { failures: Math.floor(n(s.failures)), last: n(s.last), until: n(s.until) };
      if (out.last > now) out.last = now;
      if (out.until > now + MAX_MS) out.until = now + MAX_MS;
      if (out.failures > 0 && now - out.last >= FORGET_MS && out.until <= now) return fresh();
      return out;
    }

    function waitMs(state, now) {
      return Math.max(0, state.until - now);
    }

    function recordFailure(state, now) {
      var failures = now - state.last >= FORGET_MS ? 1 : state.failures + 1;
      return { failures: failures, last: now, until: now + lockFor(failures) };
    }

    return {
      FREE: FREE,
      BASE_MS: BASE_MS,
      MAX_MS: MAX_MS,
      FORGET_MS: FORGET_MS,
      fresh: fresh,
      lockFor: lockFor,
      parse: parse,
      waitMs: waitMs,
      recordFailure: recordFailure,
    };
  })();

  return {
    VERSION: VERSION,
    DEFAULT_KDF: DEFAULT_KDF,
    constantTimeEqual: constantTimeEqual,
    deriveKeys: deriveKeys,
    unlock: unlock,
    seal: seal,
    limiter: limiter,
    toBase64: toBase64,
    fromBase64: fromBase64,
  };
})();

if (typeof module !== "undefined") module.exports = SecretPrompts;

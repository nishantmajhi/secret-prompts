# Secret Prompts

A one-page site that shows a prompt only to someone who knows its password.
Each password opens a different prompt. Type one in and press **Unlock**,
and that prompt appears, ready to copy.

The prompts are not hidden in the page. They are encrypted, and each one can
be decrypted only with its own password. Reading the page's source, saving
it, or opening the developer tools shows nothing but ciphertext.

Live demo, once the repository is on GitHub with Pages enabled:
<https://nishantmajhi.github.io/secret-prompts/>

## Using it

Open `index.html` in a browser, or serve the folder from any static host.
It needs no install, works offline, and bundles its own fonts. It does need a
secure context: HTTPS, `localhost`, or the file opened directly. Opened over
plain HTTP from another machine, it says so instead of unlocking.

Passwords are case-sensitive and spaces count. Unlocking takes about a
second, on purpose (see below). **Copy prompt** copies it, and **Lock** hides
it again.

The page is drawn as a greenhouse. A plant beside the box grows a leaf for
each character typed, glows while the password is checked, drops a leaf on a
wrong one, goes dormant while the form is locked, and bears fruit when a
prompt opens.

After three wrong passwords the form locks for 30 seconds, and every wrong
password after that doubles the wait, up to an hour. The count is forgotten
after a day without a wrong password. A right password does not reset it.
Otherwise anyone who knew one password could reset the lock between guesses
at the others.

## Changing the prompts

The prompts and their passwords live in `prompts.txt`, which is
**git-ignored and must never be committed**. Only `vault.js`, the encrypted
form, is published. One block per prompt:

```
==============================
password: correct horse battery staple
==============================
The prompt, as many lines as it needs.
```

The rules can be any length of three or more `=`. The header can also be
glued to the first rule (`=====password: ...`), and a rule can be glued to
the prompt's first line. Blank lines inside a prompt are kept, and those at
its ends are dropped. `prompts.example.txt` is a complete example.

To build:

```bash
npm install        # once: the Argon2id library used to encrypt
npm run build      # prompts.txt -> vault.js
```

Then commit `vault.js`. Every build draws a new salt, so `vault.js` changes
even when the prompts have not. The build refuses a source it cannot read
unambiguously: text before the first header, an empty password, an empty
prompt, or two prompts with the same password. It warns about passwords that
are short or a single word, and names the line rather than the password.

## How it is secured, and how far that goes

A password is stretched with **Argon2id** and a random 16-byte salt. The
setting is 64 MiB of memory, 3 passes and 4 lanes, the second one RFC 9106
recommends. **HKDF-SHA-256** splits the result into two independent values:

- a 32-byte check, stored with each prompt and compared in constant time to
  find which prompt the password opens;
- an **AES-256-GCM** key, which decrypts that prompt. GCM also detects any
  tampering with the stored prompt.

There is no server, so there are two kinds of rate limit, and they are not
equally strong:

- **Argon2id's cost.** Every guess takes about 0.7 seconds and 64 MiB on a
  desktop. That holds whether the guess is typed into the page or made by a
  program working on a downloaded copy of `vault.js`. It applies to
  everyone, and it is what actually slows an attacker.
- **The lock in the page.** This only slows someone using the form. It is
  stored in the browser, and anyone can clear it.

Because `vault.js` is public, anyone can try passwords against it offline,
on as many machines as they like, without the page's lock. The protection is
only as good as the passwords. A first name or any single word will turn up
in a list of names or words within minutes to hours. A passphrase of four or
more random words will not.

There is one salt per vault, not one per prompt. A password could belong to
any prompt, so a salt for each would make every attempt cost one Argon2id
run per prompt. That cost is better spent on stronger settings for a single
run. Every build draws a new salt.

The number of prompts and their rough lengths can be read from `vault.js`.

## Keeping it out of search engines

The page carries `<meta name="robots" content="noindex, nofollow">`. It has
no sitemap, no canonical link and no link-preview card. `robots.txt`
disallows everything, but crawlers read that file only at the root of a
host. As a GitHub Pages project site, under `/secret-prompts/`, it is never
read, and the meta tag does the work. The host's own `robots.txt`, in the
`nishantmajhi.github.io` repository, disallows `/secret-prompts/`.

## Deploying

`.github/workflows/pages.yml` publishes the site to GitHub Pages on every
push to `main`. To use it, set the repository's Pages source to "GitHub
Actions". There is no build step. The workflow uploads only the files the
page serves (`index.html`, `secret.js`, `vault.js`, `favicon.ico`, `fonts/`,
`vendor/`, `robots.txt` and `LICENSE`). A test checks that this list covers
everything the page loads and names none of the source.

## How it is put together

```
index.html            the page: markup, styles, and the script that wires
                      the form and the plant to secret.js and keeps the lock
secret.js             the decisions, with no page in them: deriving keys,
                      opening and sealing the vault, the lock's schedule
vault.js              the encrypted prompts, generated by build-vault.js
build-vault.js        reads prompts.txt, writes vault.js
prompts.example.txt   the source format
vendor/hash-wasm/     Argon2id as WebAssembly (hash-wasm 4.12.0, MIT)
fonts/                DM Sans and DM Mono, with their licences
robots.txt, favicon.ico
tests/                node --test suites, and a headless-Chrome suite
```

The scripts are classic scripts, not ES modules, because a module will not
load from a `file://` URL. `vendor/hash-wasm/argon2.umd.min.js` is copied
unchanged from the npm package, and a test checks that it still matches.

## Tests

Needs Node.js (CI uses 24) and, for the browser suite, Chrome or Edge.

```bash
npm install
npm test               # 43 checks: crypto, the lock, the build, the site
npm run test:browser   # 9 checks in headless Chrome
```

`npm test` includes a check that `vault.js` opens with every password in
`prompts.txt` and contains none of its text. Where `prompts.txt` is absent,
as in CI, that check is skipped.

The browser suite builds its own vault from passwords it knows. It then
works the page in real Chrome with real key presses, clicks and clipboard:
from `file://` and served, through the plant's scenes, through the lock and a
reload, and on a page that is not a secure context. It refuses every request
that would leave the machine. It looks for Chrome in the usual places, or
wherever `CHROME` points, and prints SKIP if it finds none.

## Licence

Source-available under a personal-use licence, not open source. You may use,
study and modify it for yourself. You may not use it commercially, and you
may not share or publish it, in its original form or modified. See
[LICENSE](LICENSE) for the full terms.

hash-wasm is MIT-licensed, and its licence is in `vendor/hash-wasm/`. DM Sans
and DM Mono are under the SIL Open Font License 1.1, and their licence texts
are in `fonts/`.

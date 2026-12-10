# Review — secret-prompts

## 2026-12-04: links moved to the `nishantmajhi` account

Built on the author's two commits (`43f964c`, `96a71bd`) on top of `81a9b11`.
The author is moving their repositories from the GitHub account
`manishmajhimidackertech` to `nishantmajhi` ("Change all to nishantmajhi").
The demo is therefore now expected at
`https://nishantmajhi.github.io/secret-prompts/`. That URL replaces the old
one in the README's live-demo line and the comment at the top of `pages.yml`;
the page itself names no absolute URL (it is `noindex`, with no canonical,
sitemap or link card). The README's search-engine section now also says that
the `nishantmajhi.github.io` repository's root `robots.txt` disallows
`/secret-prompts/` (added there by the session working on that repository).

A new test in `tests/site.test.js` checks that every `*.github.io` URL in the
README and `pages.yml` sits under the new address. It was written first and
failed against the old files. Suite: 43 before, 44 after; browser checks 9 of
9 before and after.

The 2026-11-28 entry below still names the old URL because it records what
was done then; the 2026-10-17 entry's `manishmajhimidackertech.github.io` is
the archive folder the project came from. On the shared origin it registers
no service worker and its only storage key is `secret-prompts:attempts`.
The repository has no remote; nothing was pushed.

## 2026-11-28: the author's greenhouse update

Done on `cleanup/2026-11-28`, which branches off `cleanup/2026-10-17`. Not
pushed. The repository has no remote and was never quick-pushed, so the
2026-10-17 history below is still here.

### For the author first

- **Four old passwords were sitting in the tests.** The unit tests and
  `build-vault.js`'s comment used four first names as fixtures. All four
  were real passwords for the 2026-10-17 `vault.js`, which is still in
  history, and each opens one of its six prompts. They are replaced at the
  tip (`ab1c343`). History is untouched, and `SECRETS-TODO.md` says how to
  close it. The current vault opens with none of them. Neither current
  password appears in any tracked file.
- **A Pages demo, at your choice.** `.github/workflows/pages.yml` publishes
  to `https://manishmajhimidackertech.github.io/secret-prompts/` once the
  repo is pushed and Pages is set to "GitHub Actions". That puts `vault.js`
  on the web, and the passwords are still first names (see 2026-10-17
  below). Nothing is deployed.
- **`robots.txt` does nothing under a project path.** Crawlers read it only
  at a host's root, and the `<user>.github.io` root belongs to the
  user-site repo. On Pages the `noindex` meta tag is what keeps the page out
  of search results.

### What was imported

`secret-prompts.zip` (2026-11-22), committed untouched as `fea6683`:

- the greenhouse redesign of `index.html`;
- `build-vault.js` accepting a header framed by two rules;
- `vault.js` rebuilt with 2 prompts instead of 6.

Your local `prompts.txt` (2026-11-20, 6 prompts) was replaced by the zip's
(2 prompts), at your choice. The zip's `vault.js` decrypts with exactly
those 2. Your uncommitted edit to `prompts.example.txt` was superseded by
the zip's copy, also at your choice. The zip's copy already contained that
edit.

The brief described the example-file edit the wrong way round. It was
the zip, not the local edit, that had the longer rules and the reworded
sentence.

### Fixed

- **A glued header under another header vanished** (`0943e83`). In
  `====password: a` followed by `====password: b`, the second line was taken
  as the first header's rule, and "password: b" became prompt a's first
  line. Password b opened nothing, and whoever opened a read b. The build
  now refuses it as an empty prompt.
- **CI could not run** (`ee9d5ef`). The zip had no `package-lock.json`, and
  both CI jobs start with `npm ci`. The lockfile is restored. The old one
  still carried the project's old name.
- **The build script's format comment** said "a line containing
  password:", but the parser only treats a line as a header when it starts
  with "password:" (`324da2b`).

### Web pass

- `overscroll-behavior: none` on `html, body`.
- A disallow-all `robots.txt`. There is no sitemap, Open Graph or Twitter
  card, or canonical link, and tests pin all of that.
- The Pages workflow uploads an explicit file list, and a test checks that
  it covers everything the page loads and names none of the source.
- npm: one package, no warnings, no deprecations, and `npm audit` is clean.
  hash-wasm 4.13.0 is out but was not taken. It is pinned exactly and
  vendored byte for byte, and changing the Argon2 code behind the published
  vault for no reported fault is your call.

### Tests

The import had 39 unit tests and 8 browser checks, all passing against the
update. There are now **43 unit tests and 9 browser checks**, all passing.
New:

- the glued-header regression, written first and confirmed failing;
- the robots, overscroll and Pages-list checks;
- one browser check for everything the update added to the page: a seed
  and a leaf per character, the scenes, and the fading toast. It was
  mutation-checked.

Nothing loads an "Initial commit", so the quick-push trap does not apply
here.

### Deliberately left alone

- **The passwords are first names.** That is your decision, as before.
- **The example's wording.** `prompts.example.txt` says "the three blank
  lines at its end", but the file has two blank lines there. It is your
  text and you chose that copy, so it is unchanged.
- **The "could not be checked in this browser" message** also shows when
  `vault.js` has been tampered with, which is not what it says. That is
  copy, and it predates the update.
- **`LICENSE`** keeps the third-party paragraph the licence pass added. The
  rest matches `C/Live Server/LICENSE` word for word.

---

## 2026-10-17

Rebuilt 2026-10-17 on `cleanup/2026-10-17`, not pushed. This was the
Assessment Prompt Builder, `Web/Frontend/Vanilla/manishmajhimidackertech.github.io`.
The author renamed it, moved it here, and asked for everything in it to be
replaced by one feature: a password that shows a prompt, with salted hashes
compared and attempts rate-limited, in the same theme.

### For the author first

**Your passwords are first names, and that is the weak point.** The page
cannot be stronger than its passwords. `vault.js` has to be published for
the page to work, and anyone holding a copy can guess offline, at
Argon2id's pace, without the page's lock. Each guess costs ~0.7 s and 64 MiB
on one core, so a list of common first names is minutes to hours of work.
`npm run build` warns about each one. Replace them with passphrases of four
or more random words, then rebuild. Nothing else in the design needs to
change for that.

**`prompts.txt` holds every password and prompt in plain text.** It is
git-ignored and a test fails if it is ever tracked. Keep it out of anything
you publish or sync.

**The folder arrived without its `.git`.** The earlier history (the
original at `14ef5bd`, the twelve-commit cleanup on `cleanup/2026-10-01`,
and the old README guide flagged in the previous review) is not in this
folder. If you still have that repository somewhere, this one has no link
to it. It was started fresh with `git init`, and its first commit is the
folder exactly as it arrived.

**The UI changed, at your request.** Everything on the page is new apart
from the theme: the same colour tokens light and dark, fonts, cards,
buttons, prompt box, header style and footer.

### What it does and why it has this shape

- **No server, so the prompts are encrypted, not hidden.** A static page
  that compares a hash and then shows text from its own source would give
  the text to anyone who reads the source. Here each prompt is AES-256-GCM
  ciphertext under a key that only its password produces.
- **Salted hash, compared.** Argon2id (m = 64 MiB, t = 3, p = 4; RFC 9106's
  second recommended setting) with a random 16-byte salt, then HKDF-SHA-256
  into a 32-byte check and the AES key. The check is compared against every
  stored check in constant time; the key decrypts. Argon2id rather than
  PBKDF2 because it is memory-hard, which matters most for weak passwords.
- **One salt per vault, new on every build.** Not one per prompt: the page
  cannot know which prompt a password is for, so a salt each would multiply
  every attempt by the number of prompts, for no gain an attacker would
  notice.
- **Rate limiting, in two layers.** Argon2id's cost limits everyone,
  including offline. The page's lock (three free, then 30 s doubling to an
  hour, forgotten after a quiet day, not cleared by a right password) only
  limits the form, and is said to in the README.
- **hash-wasm, vendored.** Browsers have no Argon2. The library's UMD file is
  copied unchanged into `vendor/` so the page works from `file://` and
  offline; a test checks it matches the installed package.

### Tests (2026-10-17)

```bash
npm install
npm test               # 36 checks
npm run test:browser   # 8 checks in headless Chrome
```

All pass. The suites were mutation-checked: returning a prompt for a wrong
password, changing the lock's free attempts, dropping NFC normalisation,
not stripping the rule glued to a prompt's first line (the last block of the
author's source has one), removing the lock check on submit, not hiding the
old prompt during a new attempt, and not saving a failure were each caught.
One mutation survived and is equivalent: stopping at the first matching
check, when the build refuses two prompts with the same password.

### Deliberately not done

- **Hiding the number and length of prompts.** Both can be read from
  `vault.js`. Padding would hide the lengths; it was not asked for.
- **Case-insensitive passwords.** `Tulip` and `tulip` are different
  passwords. Folding case would make the list of guesses shorter still.
- **A server.** Real per-client rate limiting needs one. With strong
  passwords it is not needed.

### Notes for the next session

- `npm install` was run with `npm_config_cache=D:\dev-tools\npm-cache`.
- The browser suite's DevTools plumbing is the old project's, trimmed.

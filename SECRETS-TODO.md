# Secrets to deal with — secret-prompts

Found 2026-11-28. Nothing was rewritten. Removing these from history is
your decision.

## Old passwords in the tests, next to the vault they open

Until 2026-11-28, `tests/build.test.js`, `tests/secret.test.js` and the
format comment in `build-vault.js` used four first names as test fixtures.
**All four were real passwords for the `vault.js` committed on 2026-10-17.**
Each opens one of its six prompts. That vault is in the history of every
commit from `cb8e119` up to the import (`fea6683` replaced it).

Anyone with a copy of this repository and its history can open those four
old prompts in a few seconds, with no guessing.

- **Not affected:** the current `vault.js`, built from the zip of 2026-11-22.
  None of the four names opens it, and neither of its two passwords appears
  in any tracked file (checked without printing them).
- **At the tip:** the fixtures are now flower names that were never
  passwords.
- **Still exposed:** the old vault and the old fixtures, together, in
  history. The repository has no remote, so this goes nowhere until it is
  pushed.

What would close it, any one of these:

1. Your usual quick push: delete the local `.git` and push a single
   Initial commit from the tip. That drops the old vault from history.
2. Rewrite the history to drop the old `vault.js` (for example with
   `git filter-repo --path vault.js --invert-paths`, then re-add the
   current one). Only do this before the first push.
3. Decide the four old prompts do not matter now that they are retired.

## The current passwords

Your current passwords are still first names, as the 2026-10-17 review
said, and that stays your decision. Once the vault is on GitHub Pages,
anyone can run a list of names against it offline.

# Security check: the live-test integration line at a7ca7718

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff.

**Verdict: PASS.** I re-signed `lt-c-attach` and `e7-lan-adapter` at a7ca7718.

## What's in it

Five merges on 9ecc2561, followed by two commits.

| Merge | What it brings in | Security sign-off |
|---|---|---|
| ce00a88f | `claude/lt3-followups-on-sk1` at cfe06600: S-K1, LT-3 and its follow-ups | at cfe06600 |
| a62fae05 | `claude/lt-e` at 8eac526a: E7 | at 8eac526a |
| 37a6c4e7 | `claude/lt-d` at 70d8e906: E5, E6, E8 to E11 | at 70d8e906 |
| 50c0cac9 | `claude/lt-d-net` at 34fa4bdc | one test-only commit (`test/no-network.test.js`, +5) |
| d64ff24a | `claude/lt-c` at 54ac3b99: Attach | at 54ac3b99 |

The two commits after the merges are 7c96eaa6 (the parse fix) and a7ca7718 (`test/electron-parses.test.js`, test only).

**What is not included.** E13 (e3b8067c, a FAIL) and LT-1 (cd2b7b1d) are not ancestors: `git merge-base --is-ancestor` returns exit 1 for e3b8067c, and the Chief of Staff checked both.

## Changes to signed code

1. **Merge a62fae05.** The conflict in the `createApp` options line was resolved as the exact union of the two signed lists:
   - `lanInterfaces` and `lanDefaultAlias` from lt-e;
   - `computer` and `readScreen` from lt3.

   The real callers, `electron/main.js:84` and `src/server/main.js:23`, pass none of them. `git show --cc` on the other four merges, limited to `src` and `electron`, shows no hand-made lines.
2. **7c96eaa6.** In three `local:*` handlers, an extra `)` had left the chooser name outside `placeCall`. The fix makes it the 6th argument. `placeCall` still starts with the `isOwn` check.
   - **Where it came from:** Tech Lead's E12 commit b40647f1 on lt-c. `main.js` already failed `node --check` at 07d6bb22, as well as at 54ac3b99.
   - **Why I missed it:** my reviews ran only unit tests, which never load `electron/main.js`.
   - **Lesson:** a review of a change to an Electron file must include `node --check` on that file. The new `test/electron-parses.test.js` now does this for every file.

## Checks

- At 7c96eaa6: `node --check` on all 205 tracked `.js`, `.mjs` and `.cjs` files under `electron/` and `src/` gave 0 failures.
- At 7c96eaa6: attach-files, chooser-gate, lan-adapter, screen-safety and computer-keys gave 68/68 pass.
- At a7ca7718: electron-parses, attach-files, chooser-gate and lan-adapter gave 17/17 pass.
- I ran no e2e. The gate does that.

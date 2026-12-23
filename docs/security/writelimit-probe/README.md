# writeLimit review (Security, 2026-12-23): ec0e2a90 against b3983101

Only the two source files are needed per side: `git archive <sha> src/server/writeLimit.js src/server/namedOutputs.js src/server/harness/limits.js src/server/pcExclusions.js`, extracted into a folder with a `package.json` of `{"type":"module"}`.
- `node run.mjs <folder> <out.json>`: folds each message in `cases.mjs` with `foldRule` and tests every file with `writeRefusal`; lists protected files that stay writable (LEAK) and asked-for files that stay locked (OVER-LOCK).
- `node diff.mjs <base.json> <new.json>`: files that went refused to writable, and back.
- `run2.mjs` / `diff2.mjs`: the same on `cases2.mjs` (files named after a colon).
- `node res.mjs <folder>`: `resolveFor` on throw-away folders (the noun "the board").
Results kept here: `<sha>-cases1.json`, `<sha>-cases2.json`.

`redos.mjs`, `redos2.mjs`: timing of `dropRepeatedParagraphs` (repeatedText.js) on a newline run after "Not checked:" and on a long unbroken word (copy the file into `rel/src/server/`). `one.mjs`, `one2.mjs`: "Don't touch the board: update board.md later". Results for e6d32a67: `e6d32a67-cases*.json`.

Round 3 (`cases3.mjs`, 24 new messages: a protected file returning as a destination, clause words, folders, quotes, semicolons) and `rule3.mjs` (the noun "the board" at depth), `wlperf.mjs` (timing of foldRule on long inputs), `wsperf.mjs` (timing of edit_file on large files). Results for bb2e7371: `bb2e7371-cases*.json`.

`redos3.mjs`: more timing inputs for `dropRepeatedParagraphs` (many groups, many unique words). Fixed file at 9381b06d. `cases4.mjs`: "Change nothing" variants for part B (not yet run on a sha).

`verbs.mjs`: which "Don't <verb> config.json" sentences set a limit (same at ec0e2a90 and a3f1d8d0): delete, remove, rename, move, replace, erase, clear, empty, truncate, append to, write into, save over, commit, format, patch, tweak, amend, revise and add to set NO limit.

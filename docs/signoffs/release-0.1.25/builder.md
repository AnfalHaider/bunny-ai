---
piece: release-0.1.25
role: builder
sha: 8d3b35336577b60f70bc0b250c88315c5507535e
verdict: PASS
date: 2026-12-29
---

# Builder sign-off, release 0.1.25 (b9888836..8d3b3533)

Verdict: PASS. Written by Builder F for both builders (Builder F and Builder D). The range holds 124 commits without merges, 91 files, 7515 lines added and 256 removed.

## Full unit run, on 7f587c7632d50e087ce62a5073638874269c34a4 (not on the final sha)

`npm test`, run by Builder F, exit 0. Builder D's merged commits are in it.

- Main group: 3473 tests, 3455 pass, 0 fail, 0 cancelled, 14 skipped, 4 todo. The only name printed under "failing tests" is Q2-26, which is marked todo.
- Guard group: 232 tests, 232 pass, 0 fail.
- K1-5 alone (test/kit-next-k2.test.js): 3 of 3 pass.

## What changed after that run (7f587c76..8d3b3533, 5 commits, 8 files)

- f45a9bfb: the download warning's points have bullet marks, a gap and the card's text size; a searched result's fit sentence ends with one full stop (bunny-app-bindings.css, the built app.css, local-search.js, test/local-confirm.test.js). Run singly by Builder F: local-confirm 5 pass, css-check 5 pass, local-search 13 pass, 0 fail.
- 3a42312b, fd4ef172: one README sentence about answering with no internet.
- 2340f1c5: one end-to-end test that still pressed a removed button (e2e/local-models.spec.js). QA ran that file on it: 17 pass, 0 fail.
- 8d3b3533: the version number (package.json, package-lock.json).

## Not run by a builder

- No full unit run was made on 8d3b3533. QA's gate on the final sha is what covers it; this sign-off does not claim its result.
- No builder ran the end-to-end suite or the gate on the final sha. QA's end-to-end run on 7f587c76: 923 pass, 1 fail (the stale test fixed in 2340f1c5), 3 skipped.
- The two display fixes were not looked at on screen by a builder. Design looked at them at 3a42312b and said yes.

## Left out of this release

- Both Inkling entries are out of the list of local models (7f587c76), with their source lines and tests; the list of named uploaders is empty.

## Known limit, for the next build

- With no internet, only the first offline model is tried: if it cannot be reached, the message waits even if another one could answer.

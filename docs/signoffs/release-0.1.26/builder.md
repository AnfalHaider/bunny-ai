---
piece: release-0.1.26
role: builder
sha: 3e60728477c1790510cdc5b3ebb8656f787e1dab
verdict: PASS
date: 2026-12-30
---

Builder sign-off for builders D, F and G together.

Run singly (invented data only):
- Before the first full gate: small run of 129 files, 999 passed, 0 failed, 2 skipped; kit-next k1, k2 and landing, each alone: 49 passed. Later small changes had their own test files run.
- After its repairs: e2e d2-panes 11 passed and design-pass2-0119 15 passed (builder D); working-line and local-models 28 passed and the picture spec 23 passed twice (builder G's report); builder F's files green (as reported); memory-guard, sources-read and css-check 14 passed; build-css --check matched.

Not run singly on 3e607284: the other test files. Not tried by me: the built or installed app, a browser or window walk, any real model or provider. Full gate on 3e607284: passed 13/13; page tests 1014 passed, 0 failed, 3 skipped (reported by Tech Lead).

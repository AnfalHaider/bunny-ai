---
piece: release-0.1.25
role: tech-lead
sha: 8d3b35336577b60f70bc0b250c88315c5507535e
verdict: PASS
date: 2026-12-29
---

# Tech Lead evidence, 0.1.25 at 8d3b3533

Written 2026-12-29.

## Code
Nothing found that stops the release. This is a review of the code, mostly by reading.

- The changes since 0.1.24 were reviewed as they came in; faults found were fixed and re-read.
- b9888836..7f587c76 read once more as a whole, by area: no conflict marks, no entry left from the models taken out, an older profile opens (new fields have defaults, paused downloads are kept), and the run helper is rebuilt with its two-process limit on an updated install. The browser page script's changes were read for large and hostile pages.
- 7f587c76..8d3b3533: warning list style and a full stop in search results; one README sentence; one end-to-end spec brought up to date; the version number (package.json, package-lock.json).

## Tests
- Full unit run at 7f587c76 (the builder's run, read by me): 3473 tests, 3455 passed, 0 failed, 14 skipped, 4 todo; guard tests 232 of 232.
- The full gate on 8d3b3533 had NOT run when this was written. If it fails and code changes, this sign-off does not cover the new code.

## Not covered by this sign-off
QA's walks and packaged-app checks, Security's sign-off, page looks and pictures. Not read line by line: the tests.

## Left for the next version
1. Offline, only the first model on this PC is tried; if it cannot be reached the message waits. That model can be a third party's file.
2. A searched or added file whose header gives no head counts has its memory need overestimated.
3. The fit word on a running model is still worked out from the free memory, which the model itself holds.
4. A model with no tools is not given the text of skills, or the note to carry on a reply that was cut off.
5. An online model that refused its tools still gets the instructions that speak of tools.
6. After a restart or a runtime change the tool check waits for the button.
7. The measured-figure code for the entries that were taken out is unused.
8. The two launch settings that let a large model run on a small card are not used yet.

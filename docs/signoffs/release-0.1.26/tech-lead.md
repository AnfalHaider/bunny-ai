---
piece: release-0.1.26
role: tech-lead
sha: 3e60728477c1790510cdc5b3ebb8656f787e1dab
verdict: PASS
date: 2026-12-30
---

# Tech Lead evidence, 0.1.26 at 3e607284

Written 2026-12-31.

## Code
Nothing found that stops the release. This is a review mostly by reading.

- The builders' changes for 0.1.26 were read as they came in and at each join; faults found were fixed and read again. Not every line of the whole range from 0.1.25 was read by me.
- 1f8352cd..3e607284 read whole: the research rule now waits for an attempt at each address the person gave, so an address that cannot be opened no longer holds web search back, and the Sources list still holds only pages read; on a phone the Artifacts page's Undo message and Select bar stand above the phone bar; small controls in the model list take a finger. The rest is tests, three help pictures, and no change to README.md or the release notes.

## Tests
- Full gate run by me, once, on 3e607284 with a clean checkout and an invented profile: GATE PASSED, 13 of 13 checks. End-to-end: 1014 passed, 0 failed, 0 flaky, 3 skipped. Unit tests passed (a passing step prints only the second group's totals: 232 of 232).
- An earlier gate on 1f8352cd failed (3 unit tests, 20 end-to-end tests). Two were faults in Bunny, fixed in this commit; the rest were tests and pictures that had not followed approved changes.

## Not covered by this sign-off
QA's walks and packaged-app checks, Security's sign-off, Design's look at the pages and pictures. Not read line by line: most of the tests.

## Left for the next version
1. The Models page footer no longer says that Bunny itself cannot set up or delete models on this PC (page words only).
2. A failed unit step in the gate prints only marked lines; keeping its whole output would save a second run.
3. Three committed dependency audit exceptions expired on 2026-12-17. The audit passes without them.
4. A picture dropped on the message box is read whole before its size is checked.

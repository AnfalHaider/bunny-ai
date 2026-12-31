---
piece: release-0.1.27
role: tech-lead
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

# Tech Lead evidence, 0.1.27 at dc536ed1

Written 2026-12-31.

## Code
Nothing found that stops the release. This is a review by reading.

- The builders' 0.1.27 changes (the waiting-line repair: no second send, words and files kept after a busy chat or a broken connection, a card that cannot be shown is said) were read as they came in; faults found were fixed and read again.
- The version change, the lock-file update of one build-time package, the README and release notes, and the two test-only repairs after it (867ce1e3, dc536ed1) were read. After 867ce1e3 the only changes are the release notes and one test.

## Tests
- Full gate on dc536ed1, clean detached checkout, its own temporary and data folders, 08:28:45 to 09:01:08: GATE PASSED, 13 of 13. Unit tests 232 of 232. End-to-end, pictures included: 1039 passed, 0 failed, 0 flaky, 3 skipped. Raw output: docs/releases/evidence/2026-12-31-v0-1-27-gate.txt.
- Two earlier runs failed, one test each, both test faults shown on 0.1.26 as well: on d6147b9c a picture raced the calm bunny (repaired in 867ce1e3); on 867ce1e3 a test closed its pretend model before the first words, so the reply was rightly tried again and its question stayed open (repaired in dc536ed1; that file then passed 80 of 80).

## Not covered by this sign-off
QA's checks and packaged-app checks, Security's sign-off, Design's look. Not every line of the tests was read. QA's real-window trials were on 4c35be54; a permission card for the /help case could not be raised there, so the broken-reply end-to-end tests are the only proof of that case.

## Known, not repaired, named in the notes
A file Bunny refuses loses the words and the file (also in 0.1.26).

## Left for the next version
1. Remove the three dependency audit exceptions that expired on 2026-12-17; the audit passes without them.
2. The refused-file repair (built for 0.1.28, not run).

---
piece: release-0.1.23
role: qa
sha: e5c4006a
verdict: PASS
date: 2026-12-25
---

QA release-0.1.23 at e5c4006a (the commit that joins the code with main): PASS, CONDITIONAL on nothing further from me. THE GATE RAN ON bcf9b998, not on this commit; this sign-off rests on the two being identical outside docs/. CHECKED: git diff --name-only bcf9b998 e5c4006a lists 10 files and every one is under docs/ (memory log of the Chief of Staff, the 0.1.22 release record, its gate evidence, its release notes, and six sign-off files of release 0.1.22); the diff outside docs/ is EMPTY, so src, test, e2e, scripts, package files and the kit are the same as on bcf9b998. I read the file list and the stat only; I did not read the content of those docs files, so I do not vouch for their text. My QA evidence for the code is in my sign-off on bcf9b998 (single test files of the six areas pass on the code and fail on the old source; src identical to 2345128b; the card tests and the first-start test read) and rests on the gate result of 13 of 13 with 769 end-to-end tests that the Chief reports: I did not run the gate or any test on this commit. The open items named there still hold: the outdated comment in src/server/app.js (next update), the earlier first-gate failure of nine end-to-end tests with no cause found, and the limits of my first sign-off.

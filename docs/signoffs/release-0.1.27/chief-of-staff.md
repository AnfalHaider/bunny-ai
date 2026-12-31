---
piece: release-0.1.27
role: chief-of-staff
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

Read by me: the whole output of the third full gate, on dc536ed1 (GATE PASSED 13/13; unit 232 of 232; page tests 1039 passed, 0 failed, 3 skipped; docs/releases/evidence/2026-12-31-v0-1-27-gate.txt); the README part and the release notes; the changes of the package file and the lock file (version 0.1.27; js-yaml 4.3.3, a build tool only); the six other sign-offs (security, tech-lead, builder, librarian, design, qa), each PASS at dc536ed1. Not read by me line by line: the code of the repair; Tech Lead and Security read it.

Checked by command: no file under src or electron changed between the first gate and the third; after dc536ed1 there are only the gate output and the sign-off files; README, notes and package file say 0.1.27; no commit credits a tool.

Two full gates before it failed, each with one page test (d6147b9c: a help picture; 867ce1e3: the folder menu). Both were races in the test and behaved the same on 0.1.26. Only the two tests were repaired. A single re-run was not accepted as a pass; the whole gate ran again.

Known and accepted for 0.1.27, repairs planned for 0.1.28:
- A file Bunny refuses (too large or unreadable) loses the typed words and the file; named in the release notes. 0.1.26 does this too.
- The notice for a card that cannot be shown disappears after about 12 seconds while Bunny still waits. Nothing is approved by it. 0.1.26 shows no notice at all.

The owner put off the detailed checks of 0.1.26; they are not part of this small update and are still owed.

Not verified when this was written: the packaged app. It is built after the push and has to be checked before publishing. The rest is in qa.md under NOT checked.

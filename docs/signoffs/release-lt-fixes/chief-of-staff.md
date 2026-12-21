---
piece: release-lt-fixes
role: chief-of-staff
sha: c3a859ba
verdict: PASS
date: 2026-12-21
---

v0.1.18 (the live-test fixes). Gate 13/13 at 6d63dcac, re-read from the output (docs/releases/evidence/2026-12-21-v0-1-18-gate-6d63dcac.md): unit 232/232 in the gate phase, e2e 723 passed, 0 failed. aea9f5eb adds only README.md (2+/2-) and docs/images/pictures.json (1+/1-) on top (git diff --stat 6d63dcac aea9f5eb). Version 0.1.18 in package.json. origin/main 58706b1b holds only v0.1.17 docs not in aea9f5eb. Release PASS from librarian 6ec677f7, qa 9091650a, tech-lead 7e6a2137, security dfbe2ae5, design 156f2177, each branch checked to add only its sign-off (security adds its review note too). Piece sign-offs: LT-1 802c2bbc, LT-2 c7147231, lt2-sec-followups 4ff8fa23, lt-c-attach and e7 a7ca7718, LT-3/S-K1 cfe06600, lt-d 70d8e906, lt-integration 2f6af409. Caught at integration: electron/main.js did not parse (fixed 7c96eaa6, now guarded by test/electron-parses.test.js). One gate hang at 07839eed traced to a parallel QA walk; passed alone three times since. Unknowns: a signed-in Claude Code run, a choice between two real adapters, native file dialogs in the real window. Carried to the next release: engine chats show Manual/Medium/Auto chips, raw model id in the Auto note, "in this reply" wording, attach dev/ino check, --fork-session, LT-2 N3, knownCache gap, the test that rewrites tracked pictures, the Urdu send-word list, over-asking buttons.

c3a859ba is aea9f5eb with origin/main (v0.1.17 docs only, 10 files under docs/) merged in, so main fast-forwards; git diff --name-only aea9f5eb c3a859ba lists only docs/. The push check counts that merge as code (diff against the main parent), so all six sign off at c3a859ba.

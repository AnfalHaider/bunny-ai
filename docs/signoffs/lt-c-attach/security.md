---
piece: lt-c-attach
role: security
sha: a7ca7718
verdict: PASS
date: 2026-12-20
---

Supersedes 54ac3b99, whose electron/main.js did not parse (from b40647f1); 7c96eaa6 fixed the three placeCall calls and keeps the isOwn check. All 205 files parse; 17/17 tests at a7ca7718. E13 is not in this line

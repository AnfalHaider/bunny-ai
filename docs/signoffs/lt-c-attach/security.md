---
piece: lt-c-attach
role: security
sha: 54ac3b99
verdict: PASS
date: 2026-12-20
---

Supersedes 07d6bb22: reads from one checked handle, at most 30 MB + 1; chooser gate gives pickFiles and pickFolder the own-page check and one chooser per window; no click after an await. 7/7 tests. LOW left: compare lstat and handle identity (v0.1.18)

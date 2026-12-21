---
piece: real-window-fixes
role: security
sha: 876bae10
verdict: PASS
date: 2026-12-21
---

Supersedes 4c2ff234. A stand-in places read answers a constant 200 available:false after windowOnly, so devices are refused as before and nothing new leaks; writes still 404. 15/15

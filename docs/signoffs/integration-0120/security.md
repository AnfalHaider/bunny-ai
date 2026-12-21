---
piece: integration-0120
role: security
sha: 7899e539
verdict: PASS
date: 2026-12-21
---

Supersedes d5ea3ed8. A fast-forward child that only removes the unused deferMore and deferredDefs state (toolSet.js back to list = kept) and its test. Otherwise the same as d5ea3ed8 (eval confinement, narrower path regex). Read-only; Builder D reports 50/50. Still non-blocking: N3, N-G1

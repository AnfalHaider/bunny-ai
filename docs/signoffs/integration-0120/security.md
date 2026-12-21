---
piece: integration-0120
role: security
sha: d5ea3ed8
verdict: PASS
date: 2026-12-21
---

Supersedes 07448e76. Five files, no app.js. The model-eval now forces confinement and refuses Couldn't-confine cards (stricter). The PC-path regex is narrower (URLs). The small-profile deferred list is recorded but not read yet. Read-only, no tests (gate running); Builder D reports 51/51. Still non-blocking: N3, N-G1

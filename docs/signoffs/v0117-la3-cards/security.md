---
piece: v0117-la3-cards
role: security
sha: d5260ff4
verdict: PASS
date: 2026-12-20
---

replaceIn splits once; same checks, order and messages; the size check stays before the join; no path, permission, checkpoint or write change; tests honest (new pre-build refusal case); e2e change is test-only, read-only API polling. Read only, the gate runs the tests

---
piece: rt3-credit-fallback
role: security
sha: db285c96
verdict: PASS
date: 2026-12-21
---

MEDIUM. Reorders the fallback after a 402 within the same rankModels pool and the same Auto or 'when a model is busy' setting; error text stays redacted; the refetched model list carries no keys; attempts capped at 6. 8/8 tests

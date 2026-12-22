---
piece: integration-0120
role: security
sha: 4d17afaa
verdict: PASS
date: 2026-12-22
---

Supersedes 7899e539. The final candidate adds the model line 99c10230 (UI wording and CSS, textContent) and the eval guard (scripts/model-eval with the request guard on, a token on every call). Both are also signed on their own (model-line-0120, eval-guard-0120). model-eval and request-guard 39/39. Still non-blocking: N3, N-G1

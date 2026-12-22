---
piece: eval-guard-0120
role: tech-lead
sha: 4d17afaa
verdict: PASS
date: 2026-12-22
---

model-eval keeps the request guard on: createApp gets a made token (requestGuard.makeToken) and every call carries x-bunny-token; no localGuard:false left in scripts. Confinement still forced. model-eval 12/12. Scripts only; sits on model-line 99c10230 (signed).

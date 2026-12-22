---
piece: eval-guard-0120
role: security
sha: 4d17afaa
verdict: PASS
date: 2026-12-22
---

model-eval runs with the request guard on (its own launch token on every call, no localGuard false outside test/). The key comes only from BUNNY_EVAL_KEY into an in-memory store on an invented profile. Commands are confined with the hard stop, Windows only. 39/39

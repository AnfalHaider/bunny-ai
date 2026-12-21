---
piece: p0-wiring-0120
role: security
sha: f5871d80
verdict: FAIL
date: 2026-12-21
---

Piece D rebased on the wiring. C1, C2, C3, forgetChat, the judge inputs and the preflight are fine. W-P1 (a plain Allow on the taint card is recorded as reply) and W-P2 (a pre-taint chat Allow skips the taint card) are unchanged in app.js and now live with the real ledger. 42/42

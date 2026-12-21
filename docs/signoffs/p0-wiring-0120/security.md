---
piece: p0-wiring-0120
role: security
sha: 1bf1f21e
verdict: FAIL
date: 2026-12-21
---

HIGH. W-P1: a plain Allow on the taint card is recorded as reply scope (the offered kind is used, not the clicked one). W-P2: priorAllow lets an Allow from before the taint skip the taint card, which 0.1.19 never allowed. Device-only, the card scope, forgetChat and the memory gate are fine. Piece D (8a97f0c8) is not merged here (stubs), so it must merge before release. Seam 14/14

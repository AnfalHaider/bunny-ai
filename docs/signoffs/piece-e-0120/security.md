---
piece: piece-e-0120
role: security
sha: e0c97d6f
verdict: PASS
date: 2026-12-21
---

Supersedes d413d31f. W2a is met (pending buffer, redacted there, a tail of longest secret minus one held while running). W2b is met (p.out is append-only, cut after redaction). Non-blocking: a short second prompt after a secret may be held until more output. The wiring (W1 rest, W2 card-only, W3) is still for review. 11/11

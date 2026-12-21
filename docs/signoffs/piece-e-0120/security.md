---
piece: piece-e-0120
role: security
sha: d413d31f
verdict: PASS
date: 2026-12-21
---

Supersedes 61affcab. W1 token (128-bit, 404 without it) and W4 (stdin only when interactive) are met; W2 redaction is in. Before the wiring: W2a a split echo can leak part of a secret before redaction; W2b redaction shifts p.read. The wiring (W1 rest, W2 card-only secret, W3) is still for review. 10/10

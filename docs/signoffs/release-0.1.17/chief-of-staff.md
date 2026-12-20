---
piece: release-0.1.17
role: chief-of-staff
sha: 9ecc2561
verdict: PASS
date: 2026-12-20
---

Gate 13/13 at 1b17b60c, re-read from the output (docs/releases/evidence/2026-12-20-v0-1-17-gate-1b17b60c.md); 9ecc2561 adds one README line (checked: git diff --stat 1b17b60c 9ecc2561 = README.md 1+/1-). Version 0.1.17. origin/main a7dbbca2 is an ancestor. Security piece sign-offs for all 8 pieces (resilience a7827c25, w1 98bb0898, w2 dee4f32f, w3 cf981f6a, w4 a2cb8616, w5 e6a3318b, deps 2e14aefa, la3-cards 8af27845) and release PASS from security, tech-lead, librarian, design, qa at 9ecc2561, each branch checked to add only its sign-off. LA-3 and W4-12 failures diagnosed and fixed (d5260ff4; cards race proved with a delay). c958d406 and 7d29df2a covered as ancestors. Carried to v0.1.18: Stop during retry wait message, window-only query strip, 10-minute Desktop cache, phone 403 noise, picker startup race. Unknowns: real downloads, sign-ins, update install, computer use and Chrome, real phones.

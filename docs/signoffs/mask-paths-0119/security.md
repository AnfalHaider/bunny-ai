---
piece: mask-paths-0119
role: security
sha: 9aae940f
verdict: PASS
date: 2026-12-21
---

LOW, display only. A secret flag's value is masked unless it starts with - or @ or like a path; non-secret flags, packages and paths stay shown, so the program that runs is visible. N1: github: and https: values after a secret flag are masked (accepted residual). 9/9

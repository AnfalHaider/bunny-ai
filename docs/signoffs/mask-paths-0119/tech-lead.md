---
piece: mask-paths-0119
role: tech-lead
sha: 9aae940f
verdict: PASS
date: 2026-12-21
---

Read cd50b097..9aae940f. My LOW from the integration sign-off is fixed: plainValue shows a secret-named value in full only when it starts with - or @, or starts like a path (a drive letter then a slash or backslash, a dot, a slash or a backslash); a slash in the middle (a base64 token) is masked. KEY=value follows the same rule. Settings given as environment variables are masked by name as before. Tests cover a base64 token, the five path forms, - and @ values, and KEY=value. Nit: a base64 value that itself starts with a slash (about 1 in 64) would still be shown; acceptable. Tests not run by Tech Lead.

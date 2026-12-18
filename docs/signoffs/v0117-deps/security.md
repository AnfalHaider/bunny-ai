---
piece: v0117-deps
role: security
sha: 5cc7ab93
verdict: PASS
date: 2026-12-18
---

Only two overrides (cross-spawn ^7.1.2, tar ^8.1.9), both dev; lockfile resolves 7.1.2 and 8.1.9, drops tar's four old helpers, adds nothing; full audit 0 high or critical, omit=dev 0; the gate's audit judge passes; no exception renewed

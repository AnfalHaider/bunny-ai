---
piece: gate-deps-pictures-0120
role: security
sha: 1035db13
verdict: PASS
date: 2026-12-22
---

MEDIUM. The plist override to 5.2.2 (xmldom 0.9.12, base64-js removed) is dev-only electron-builder, from the npm registry with integrity, for GHSA-rwwr-mcmf-whxp; the builder reports the audit clean and dist building. Nit: pin exactly like the other overrides. The e2e fix is test only. The pictures are from the invented profile (2 checked).

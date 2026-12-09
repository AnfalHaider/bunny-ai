---
piece: v0117-w3-stop
role: security
sha: 4e44dd0e
verdict: PASS
date: 2026-12-09
---

W3 (S1 server): background helpers get their own abort; the stop route (already on the device list) stops a reply or helper; chat delete stops helpers below it, programs and owned terminals; server close stops terminals; 288 of 296 related tests pass in an invented profile, the 8 failures are office-make and documents, which fail the same way on main here (no docx package)

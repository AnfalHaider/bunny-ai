---
piece: lt1-remotetrigger
role: security
sha: cd2b7b1d
verdict: PASS
date: 2026-12-20
---

RemoteTrigger only added to DISALLOWED_TOOLS; EXPECTED_TOOLS and the init check unchanged (any unexpected tool still stops the run); new message adds a next step and names only the tools Claude Code listed. No guessed names: the strict check covers unknown tools. Read only

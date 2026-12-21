---
piece: write-limit-0120
role: security
sha: 277e2116
verdict: FAIL
date: 2026-12-21
---

Supersedes the FAIL at cde7a4af. F1 (real path, NTFS aliases, junctions) and F2 (only origin person) are fixed, with tests. F3 is new: processed is a count, so after a rewind or an edit a newly typed limit is not read. Track processed messages by id. 22/22

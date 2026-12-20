---
piece: lt1-remotetrigger
role: security
sha: 802c2bbc
verdict: PASS
date: 2026-12-20
---

Supersedes 564adf4e: N1 resumes the original conversation on a retry (new chats stay fresh); N2 sends a checked notice event that is not saved as the reply; CLI reader unaffected. 24/24 tests. Resumed-chat double-prompt risk is not a security issue; --fork-session on the first start is recommended

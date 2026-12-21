---
piece: signin-once
role: security
sha: da6d61e5
verdict: PASS
date: 2026-12-21
---

MEDIUM. Session cookies in the panel partition only are re-set for 30 days with the same scope and flags (prefixes hold); removals are left alone; clearData clears only that partition, only from Bunny's window. 22/22

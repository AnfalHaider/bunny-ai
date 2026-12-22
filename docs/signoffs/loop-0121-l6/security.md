---
piece: loop-0121-l6
role: security
sha: c2cd7d4b
verdict: PASS
date: 2026-12-22
---

HIGH, supersedes 125e2825, on claude/loop-0121-limits-r4. W5: the log is only the whole name plus one text extension at the top level (log.md.exe, log-utils.js, log.ps1 and catalog.md are tested as refused). W6: no card for a non-ASCII path, and the card shows and lifts the same real path. The lift lasts one reply and is never saved. W1 to W4 and N-L6c still met. 3326e7e9 alone has no lift path and is fine (needs its own sign-off if shipped without the card). Non-blocking: N-L6d a runs-later line on the card, N-L6e at most about 3 cards per reply, N-L6f refuse link commands under named-file limits too. 56/56, and 44/44 at 3326e7e9

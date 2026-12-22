---
piece: loop-0121-l6
role: security
sha: 9c4cabf4
verdict: PASS
date: 2026-12-22
---

HIGH, supersedes c3fdd31c, on claude/loop-0121-limits-r4; the owner approved the card 2026-12-22. leftAloneNote no longer prints a name with a non-printable-ASCII character (control, RLO, look-alike, new line); it is counted instead. Printable names stay in code spans. This only removes text and lifts nothing; everything signed at c3fdd31c is unchanged. 64/64

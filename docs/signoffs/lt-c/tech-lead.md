---
piece: lt-c
role: tech-lead
sha: 54ac3b99
verdict: PASS
date: 2026-12-20
---

Supersedes my PASS at c23e93e9. Diff read c23e93e9..54ac3b99 (5 commits): Attach now reads from the one handle it checked (fstat: plain file, at most 30 MB) in 1 MB chunks capped at 30 MB + 1, so a file that grew after the check is refused; the handle is always closed. As in Quick ask, open() on Windows still follows a link swapped in after the lstat, but the handle's own kind and size are checked. New chooser gate: pickFolder (which had no own-page check) and pickFiles answer only Bunny's own page, one chooser per window at a time. The Attach catch shows a message instead of clicking the page input after an await. The status line uses --bad (defined in app.css). Both my LOWs are closed. E1, E4, E12 and the chips change are unchanged since c23e93e9. Tests not re-run by me (Builder C: 7/7 and 42/42).

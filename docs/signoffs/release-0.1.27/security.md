---
piece: release-0.1.27
role: security
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

Security, 2026-12-31. PASS by reading what changed since 0.1.26 (3b05b70a) up to dc536ed1: the waiting-line repair (f39d65f0, 4f87287f), no resend of a posted message and the new answering flag on GET /api/sessions/<id> (45bd274d), words and files kept when /new or /clear leaves a chat, a card that cannot be shown leaves a notice that disappears after about 12 seconds and comes back on the next send, and nothing is approved by it (0361473f, 4c35be54); the notice is to be made lasting in 0.1.28, version 0.1.27 and js-yaml 4.3.3 in the lock file, development only (fd6673a6), README and notes, the picture test and the folder-menu test. No open finding. A one-time Allow does not carry to a resent reply; an unanswered card waits, and ending the reply counts as no. Not tested by Security: I ran nothing and did not see the new tests pass (the gate output at 0247ed63 shows 13 of 13 on dc536ed1); how long that notice stays; the claims in the notes about real-window tries are the testers', not checked by me; the page code was read by diff, not used in the installed app; document readers and the file worker are not permission-limited; allowed commands can still read Bunny's data folder and the internet; libraries were checked against lab copies only. Supersedes the 0.1.26 sign-off and the first text of this file (94442dc9), which said the notice was lasting. Low points for a later build are kept with Security and the Chief of Staff.

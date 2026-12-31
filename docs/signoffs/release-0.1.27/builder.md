---
piece: release-0.1.27
role: builder
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

Builder, 2026-12-31. PASS for 0.1.27 at dc536ed1.

Built by builders: the waiting-line repair (no second send; words and files kept after a busy chat, a broken connection, /new or /clear; a card that cannot be shown is said), version 0.1.27 with js-yaml 4.3.3 in the lock file (development only), and two test-only repairs (867ce1e3, dc536ed1).

Ran while building, by me: targeted page tests and unit files for the waiting-line repair, on earlier commits; the three picture tests after the 867ce1e3 repair (3 passed).
Ran on dc536ed1 by me: only `node --check e2e/folder-menu.spec.js`. The full gate on dc536ed1 was run by others, not by me (13 of 13, docs/releases/evidence/2026-12-31-v0-1-27-gate.txt).
Not run by me: the gate, the packaged app, a real window.

Known faults, accepted for 0.1.27:
1. A file Bunny refuses (too large or unreadable) loses the typed words and the file, and another model may be asked without them. Also in 0.1.26. Repaired for 0.1.28, not yet run.
2. The notice "could not be shown" (a question or permission card) disappears after about 12 s: bindErrorToast clears any plain notice, although the comment at src/ui/chat.js:2092 says it stays. The test in e2e/broken-reply.spec.js waits only 10 s, so it could not see it. Found by Design, confirmed by the Chief.

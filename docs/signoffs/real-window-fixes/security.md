---
piece: real-window-fixes
role: security
sha: 4c2ff234
verdict: PASS
date: 2026-12-21
---

MEDIUM. windowOf now gets event.sender and runs after the isOwn sender check, which is unchanged for Attach (plus the chooser gate) and Save as; the dialog stubs are set only at test time through app.evaluate, and e2e is not in build.files. 13/13

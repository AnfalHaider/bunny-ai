---
piece: lt-c-attach
role: security
sha: 07d6bb22
verdict: PASS
date: 2026-12-20
---

MEDIUM. dialog:pickFiles checks isOwn on the sender frame like the other window-only handlers; the page sends only a chat id (UUID), the folder is looked up in main, paths come only from the native chooser and never go back; lstat skips links and non-files; at most 8 files of 30 MB each. 3/3 tests

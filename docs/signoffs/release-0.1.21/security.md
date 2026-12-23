---
piece: release-0.1.21
role: security
sha: 8644d8b5688dbdc844cbb9c647720afa4a7872ce
verdict: PASS
date: 2026-12-23
---

Checked by diff, nothing run. src, package files, scripts and .bootstrap are byte-identical to 47b074b8, which I reviewed (writeLimit a3f1d8d0, repeatedText a831fab8, plan.md wording 47b074b8). Since 47b074b8 only these changed: 3 e2e test files (browser-lock.spec.js, helpers.js, ux-audit-0119.spec.js: waits and a model-filter setting, no product code, no new dependency), release notes v0.1.21-notes.md (read: the known limits match my findings: curly apostrophe, missing verbs, phrasing gaps, board by name), and docs/images/keep-going.png (viewed: invented profile Sam, folder notes-app, no real data). Stays open for 0.1.22: Don't-verbs (delete, remove, rename, move, replace, clear, reset, append to) set no limit; curly apostrophe sets no limit; FILE_TOKEN is quadratic on a very long path-like run (40,000 characters about 4 s); Y-list phrasings (Change nothing inside a longer sentence); the board 5 folders deep stays writable; plan.md wording: a general go on should not count as approval under Auto. None is a regression against ec0e2a90.

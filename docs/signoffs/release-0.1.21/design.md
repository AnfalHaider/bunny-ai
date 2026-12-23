---
piece: release-0.1.21
role: design
sha: 8644d8b5
verdict: PASS
date: 2026-12-23
---

2026-12-23. Live look at 3cd2ad29 (invented profile, scripted model, 375 and 1280, light and dark): limit card (two buttons, no text box, Escape keeps protected, runs-later line, long path wraps), end-of-reply note, write card in Ask mode. Cards confirmed unchanged from the diff 3cd2ad29..a3f1d8d0 (src/server only, no src/ui change). Pictures: keep-going.png redrawn at ab4a86d3 from 47b074b8, pictures project 23/23 matching. Checked from git diff --stat: ab4a86d3..8644d8b5 changes only the release notes and three e2e files, so src and docs/images are the same as the commit I looked at; the only src change since a3f1d8d0 is one prompt-text line for the model in src/server/app.js (not shown to a person). Not run at 8644d8b5 (no tests, PC in use). Not checked: real Electron window and native dialogs, the 720 px width, the unchanged-files list beyond three cards, contrast of disabled states. Known and accepted for 0.1.22 by the Chief: limit notice vanishes after the reply, update_tasks wording in Bunnys check.

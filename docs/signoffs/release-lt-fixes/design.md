---
piece: release-lt-fixes
role: design
sha: aea9f5eb
verdict: PASS
date: 2026-12-21
---

Re-signed at aea9f5eb. Diff from ca1eab2b is package.json, package-lock.json (version 0.1.18) and three wording lines (README x2, pictures.json alt): 'Phone access' became 'Use Bunny in a browser', which matches the h3 in src/ui/settings.html at this sha. No UI or picture change. The five help pictures were looked at on ca1eab2b and match their alt text (the phone-adapter alt now names the new heading; the picture itself shows only the row). Screens were checked earlier at 2f6af409, both themes, phone and desktop. Not checked: real Electron window, native file dialogs. v0.1.18 items still open: engine chats show Manual/Medium/Auto-Chat chips; grey Auto note shows the raw model id.

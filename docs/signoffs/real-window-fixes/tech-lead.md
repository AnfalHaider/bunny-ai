---
piece: real-window-fixes
role: tech-lead
sha: 4c2ff234
verdict: PASS
date: 2026-12-21
---

Read ff327cdf..4c2ff234. The fix is right: main.js:120 windowOf(sender) does BrowserWindow.fromWebContents(sender) and checks w.webContents === sender, so given the IPC event it returned null and the dialog had no owner; attach-files.js:20 and made-file.js:40 now pass event.sender. Grep of electron/ for every windowOf, getWindow, fromWebContents and show*Dialog call: no other handler hands the event where a webContents is wanted (main.js:245 and :334 use fromWebContents(event.sender); senderAllowed and browserViews.compare/control/handle get event.sender; quick-ask.js:158 passes its own window). The fakes now give a WebContents-shaped sender and strictWindowOf, so the unit tests fail with the old call. e2e/real-window-dialogs.mjs drives the real window in invented temp folders (BUNNY_DATA_DIR, user data, files) with the dialogs stubbed in the main process and checks each was given a real BrowserWindow; the new gate step is full-gate only, like the window-only walk. Tests not run by Tech Lead.

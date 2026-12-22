---
piece: release-0.1.20
role: design
sha: d7854663
verdict: PASS
date: 2026-12-22
---

Live check on d7854663 (invented profile, stand-in provider on localhost), 375 and 1280, light and dark: the per-reply model line reads 'gpt-4o (OpenAI)' above the reply, colour is --text-dim (about 5.5:1 light, 7:1 dark; measured computed colours match), wraps cleanly on the phone. Earlier checks: model-line code at 99c10230, 7 help pictures at 1035db13 (should-fixes on task-doing.png and plan-undo nits queued for 0.1.21 by the Chief). Not checked: real Electron window and native dialogs, 720 px width, Code-job weak-model notices live, fallback and free-model label variants live.

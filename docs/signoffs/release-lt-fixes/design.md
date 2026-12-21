---
piece: release-lt-fixes
role: design
sha: 2f6af409
verdict: PASS
date: 2026-12-21
---

Checked by drawing the real UI from the commits on an invented profile (made-up models, chats, schedules), 390 and 1100 px, light and dark, no script errors, no page overflow. E7 adapter row (8eac526a): select, note and line stay inside the row at 390; VPN line wraps. Automation status (c23e93e9, c8bcf5fe, 7a565334): own wrapping line; paused and failed in --bad, 'Ran on X' in --warn-text. Permission cards (b8a8b2ba): new target words fit, long URL wraps. Picker line 'about N tokens of context (the server did not say)'. Claude Code (account) chip, Try-again fallback notes, Attach error texts all read fine. 2f6af409 adds one line (openSession repaints the picker): confirmed from the diff and its e2e, not re-drawn. Not checked: real Electron window, native file dialogs, live retry run, real adapter detection. v0.1.18 items: engine chats still show Manual / Medium / Auto-Chat chips; the grey Auto note shows the raw model id (gemma-4b) where other notes show display names.

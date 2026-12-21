---
piece: voice-input
role: tech-lead
sha: 224c4234
verdict: PASS
date: 2026-12-21
---

Supersedes my CHANGES at 23baab99, 03f7abdc and 38dd3892. M1: electron/media-permission.js puts one request and one check handler on the shared default session (main.js); quick-ask.js no longer sets its own refuse-all handler (one-line diff, line endings kept). M2: for Bunny's own page in a Bunny window only, it allows media with audio only, plus notifications, fullscreen and clipboard-sanitized-write; everything else, and the bar, artifact pages and panel views, are refused. 5 unit tests. LOW: the status line names the provider. Nit: the tooltip refreshes on focus and visibility. From my first review: provider choice is only connected Groq or OpenAI, at the stored or default base URL (custom OpenAI-compatible providers never receive audio); key via providerKey; the clip stays in memory (6 MB cap, 60 s timeout); devices refused; plain error for each failure; a reply in progress is not disturbed. e2e/w0121-voice-permission.mjs (real window) is for QA: not run by Builder or Tech Lead. Tests not run by Tech Lead.

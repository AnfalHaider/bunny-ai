---
piece: lt-c
role: tech-lead
sha: c23e93e9
verdict: PASS
date: 2026-12-20
---

Read 9ecc2561..c23e93e9 (8 commits). E1: pass-5 trim keeps every system message, the last person's message and everything after it; tool calls go with their answers; no orphaned answer at the start; one note. Proven with node on a copy of chat.js at c23e93e9: the three cases that failed at 7655448c (last message dropped x2, TypeError) now keep the last turn whole, and a two-answer tool group is kept or dropped together at budgets 8500/7000/4000/100. Real-window floor 2,000 only for a reported or /api/show window; guessed keeps 12,000. E4: ok:false is the only failure signal, pause after 3 in the store; fits Builder A's fallback if a fallback success passes ok:true and names the model that answered. E12: four Electron choosers plus Attach through dialog:pickFiles (page gets bytes, never a path; links and >30 MB refused). Chips cleared on new/open chat. LOW, not blocking: attach does lstat then readFile (a swap in between is not caught; quick-ask also checks the handle); the catch fallback clicks the page input after an await, which Chromium may ignore. Suite not re-run by me (Builder C: 2160/2177, 0 fail, 13 skipped).

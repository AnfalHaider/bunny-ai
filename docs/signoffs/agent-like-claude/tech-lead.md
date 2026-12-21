---
piece: agent-like-claude
role: tech-lead
sha: afad9117
verdict: PASS
date: 2026-12-21
---

My CHANGES at 0a73ed74 (M1) is met. Delta 0a73ed74..afad9117 read. M1: the model's own task list never waives the 'tokens' spending card; it may waive only 'stalled', up to stallWaivers (3) per reply; the person's 'Keep going, and don't ask again for this job' waives both for that message only and is cleared at the next reply and on chat delete; the token card says minutes, steps and about N M tokens; tests show the token card with open steps and the stalled card with zero waivers. Nits fixed: readLogs and longJobGo cleared on delete; comment accurate; write_file's read check compares Windows paths case-insensitively. Security F1/N1: the declined and blocked strings say not to get the same result another way. Stated rules: only user turns the message route marks origin 'person' (not a schedule, not a device); helper tasks (app.js:3657) and relays (:3828) are appended with no origin, so they are never rules; pasted blocks, quotes, indented text, long messages and messages with attachments are ignored; the rules are quoted as 'The person may have said'. All ten spec items stay built and tested (my 0a73ed74 review); my S8 is closed by 5c8f8393. Tests not run by Tech Lead.

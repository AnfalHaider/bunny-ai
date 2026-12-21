---
piece: engines-out-1
role: tech-lead
sha: e18e0dc0
verdict: PASS
date: 2026-12-21
---

Full read of 38022af0..8f3cfec7 (CHANGES M1, L1), then 8f3cfec7..04353e11 and 04353e11..e18e0dc0. M1 fixed: leftovers() returns small:true when only small files (record.json) are there; the screen then names small files with their KB, 'Delete these files', no sign-in claim, and the server attempts no sign-out (signIn false). L1 fixed: moveEngineChat runs right after the chat is read in the message route, before the person's message is added, so the divider comes first and the handover check (handoverPending) sees it on that same reply. Nits fixed: engineId in the summary row lets the start-up move skip other chats without reading them; settings PUT drops engine, engines and useBunnyEngine; ENGINE-RULES and sign-in dialog CSS gone; chat.js comment fixed. Earlier checks stand: every B1 surface from my 71518c04 list is gone; unpack.js byte-identical and killTree/minimalEnv unchanged, so Bunny local and plugin installs keep their behaviour; no engine turn can run and a PATCH cannot set an engine; cleanup needs confirm:true, signs out first with the hash check, deletes nothing on a failed sign-out unless anyway:true, and touches only <data>/engines; screens match Design's d21b73e5 word for word. Security's N1/N2 delta not covered by this sign-off. Gaps that stay with QA: dark and 390 px shots; w4-window-walk.mjs and scenes.mjs not run. Tests not run by Tech Lead.

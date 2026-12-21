---
piece: integration-0119
role: tech-lead
sha: 1af00d6f
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 056e3645 (06d9b8c6). Delta is test-only: w0115-qaudit stand-in internet also answers Bing and Wikipedia with empty pages (cannot make a row pass, results still come from the DuckDuckGo stand-in), and the scripted model answers small talk as small talk (row B9, its check unchanged); scenes.mjs pins the engines-left-over card to whole pixels for the picture, no assertion there. Nit, pre-existing: B9 says no search but does not check searches.length is 0. Read only; tests not run by Tech Lead.

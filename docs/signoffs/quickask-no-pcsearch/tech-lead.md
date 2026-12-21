---
piece: quickask-no-pcsearch
role: tech-lead
sha: b938b1fd
verdict: PASS
date: 2026-12-21
---

Read diff 38022af0..b938b1fd (quick-ask.js is a CRLF-to-LF rewrite; git diff -w shows 6 real lines). Server: barPc, pcLookupFirst and pcSearchBarAuto are gone; a textOnly request gets only web_search/read_url and chatPc is false for it, so the bar cannot reach search_pc/read_pc_file by any body; git grep finds no leftover of pcSearchBarAuto, pcLookupFirst, search-settings, pc-item or a 'bar' gate. Old chats: holdsPcText is now flag-only (pcService.js), runTool writes pcTainted on its three steps, sessions.append keeps it, and normalise marks pre-flag steps once by title; an old Quick ask chat holding PC text gets no web look-ups (quickHoldsPc) and is told to open in Bunny. Bar: a file question shows the Ask in Bunny card (FILE_QUESTION before asking; FILES_WORDS on needs-window; own 'pc-chat' after a refusal) and nothing is searched. My B2 is closed: README use case 6 is '(in a chat)' / '(in a Bunny chat)'. LOW (docs): README:117 and :349 still describe the Quick ask 'Search this PC is off' card, which this piece removes; fix with my S1 README clean-up. Nit: legacyPcStep checks fullResult only (old holdsPcText also looked at result); the step titles cover the same steps. Tests not run by Tech Lead.

---
id: L009
date: 2026-12-21
session: builder-c
title: A file no test imports needs its own parse check
triggers: [syntax, main.js, preload, electron, node-check, scripted-edit, parse]
files: [electron/main.js, test/electron-parses.test.js]
cost: unknown
evidence: 'lt-c 54ac3b99 shipped electron/main.js with one extra ) on three local:* handlers (SyntaxError: Unexpected token ")" at line 251). Every unit test passed because main.js and preload.cjs cannot be imported by a test and the tests that touched them only read them as text. Builder D fixed it in 7c96eaa6; a7ca7718 added test/electron-parses.test.js (node --check on all 205 .js/.cjs/.mjs under electron/ and src/, about 3 s), which fails with the broken file and passes with the fix.'
status: live
---

**What happened.** A scripted edit added a chooser name to three `placeCall(...)` lines in
`electron/main.js` and sliced one character too few. The file no longer parsed, so the app
could not have started. The unit suite stayed green: `main.js` and the preload script
cannot be imported by a test, and the tests that mentioned them searched their text.
A reviewer or a launch would have been the first thing to find it.

**The rule.** A green suite says nothing about a file no test loads. Every source file
the app starts from gets a syntax check in the unit suite.

**Why:** reading a file as text proves a string is there, not that the file is valid.

**How to apply:** after any scripted or bulk edit, run `node --check` on each file you
touched, then rely on `test/electron-parses.test.js` to keep doing it. Prefer an editor
edit or a short diff review over a slice-by-index script for code.

---
piece: loop-0121-l6
role: security
sha: c892b9ec
verdict: FAIL
date: 2026-12-22
---

HIGH, supersedes 84bc7961. W1, W3 and W4 are met (window-only from the server, one plain May-I-edit file); W2 is accepted. W5 (blocking): the log still fits log.md.exe, src/log-utils.js and tools/log.ps1 (limits.js:61); fit only an exact text-file name at the top level. W6 (blocking): FILE_NAMED is ASCII-only, so May I edit notes-app.js with a U+2010 hyphen lifts app.js (limits.js:70); the rest of the question must be exactly one ASCII file name. 33/33

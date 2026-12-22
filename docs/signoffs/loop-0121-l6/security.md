---
piece: loop-0121-l6
role: security
sha: 125e2825
verdict: FAIL
date: 2026-12-22
---

HIGH, supersedes c892b9ec. W1 (only a fixed card from Bunny's own code, one file, exact Allow this file), W2 (protect by name, kind or tests first, no card for those), W3 (403 for a device, plus the from tag), W4, W6, N-L6a and N-L6c are met. W5 is still open: resolveFor (limits.js:60) is unchanged, so log.md.exe, src/log-utils.js and tools/log.ps1 fit the log and are writable with no card; fit only an exact text-file name at the top level, and add tests. 54/54

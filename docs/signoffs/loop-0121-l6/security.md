---
piece: loop-0121-l6
role: security
sha: fdefd035
verdict: FAIL
date: 2026-12-22
---

HIGH, supersedes 9c4cabf4. W7: writeLimit.js:80 removes every file or files word whenever the object names a file, so Don't touch app.js or any files now protects only app.js instead of everything. Drop file only right after the name, and add tests. 65/65

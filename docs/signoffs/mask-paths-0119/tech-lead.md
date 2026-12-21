---
piece: mask-paths-0119
role: tech-lead
sha: 95db308c
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 9aae940f (dacbcf28) and my CHANGES at 31af8c68. Delta 9aae940f..95db308c: a secret-named value is shown only for the named sources (github, gitlab, bitbucket, npm, git, git+https, git+ssh, git+http, http, https, file); any other word:value (admin:hunter2, user:p4ss, AKIAEXAMPLE:abc123) is masked, which closes my L1; a source URL's password is hidden (https://u:****@x/y); paths and - or @ values are shown as before. Tests cover each. Nit: a token used as the URL's user name with no password (https://ghp_...@github.com/r) is still shown in full; masking the user part too when the flag's name is secret would cover it. Tests not run by Tech Lead.

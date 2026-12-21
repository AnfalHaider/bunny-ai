---
piece: mask-paths-0119
role: tech-lead
sha: ca7e399c
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 95db308c (db64c57f). Delta 95db308c..ca7e399c (c3f6c6a1, ca7e399c): my nit is closed. Under a secret-named flag or KEY the whole login of a source URL is masked (https://****@github.com/r, so a token used as the user name is hidden); under any other name, and for a bare argument, only a password is hidden (https://u:****@h/r) and a login with no password is shown. Two old test expectations changed to the new rule (one list entry moved from --key to --from, because a git@ login under --key is now masked); a new test covers a token as user name, a secret name with user and password, and non-secret names. Tests not run by Tech Lead.

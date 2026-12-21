---
piece: signin-once
role: tech-lead
sha: 7985ccf8
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at e8682206 (fc79a761). Delta e8682206..7985ccf8: registrableDomain is gone; a Secure SameSite=None session cookie is kept only when its domain equals a top-level host the panel loaded or is a parent of one (.example.com for www.example.com), case-insensitively. Sibling sites on a shared host (foo.github.io, bar.github.io) are no longer treated as one, and the browser itself refuses a cookie set on a public suffix, so a parent match cannot widen to github.io. My LOW is fixed and the comment is accurate. Still standing: Security should sign; move the inline confirm to askConfirm when ux-audit-0119 lands. Tests not run by Tech Lead.

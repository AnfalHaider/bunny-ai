---
piece: signin-once
role: tech-lead
sha: 14ef477b
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at da6d61e5 (ccf86293). Delta da6d61e5..14ef477b: the Browser panel heading and group are wrapped in #browser-panel-section, hidden by default and shown only when the desktop bridge has browserView.send; e2e checks it. My nit is fixed. Everything else as in ccf86293: Security should sign too (session cookies kept on disk 30 days); move the inline confirm to askConfirm when ux-audit-0119 lands. Tests not run by Tech Lead.

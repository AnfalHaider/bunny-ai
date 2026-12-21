---
piece: ux-audit-0119
role: tech-lead
sha: 4c401622
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at fbda2391 (791881a2). Delta fbda2391..4c401622: both my nits are fixed. mask-secrets.js masks a secret-looking setting, --api-key VALUE, --token=VALUE and KEY=VALUE in the arguments to dots plus the last 4 characters; everything else stays exact (it may over-mask the argument after a flag such as --no-auth, which is harmless). embed.js installs the focus trap in every Settings page and records in the capture phase whether a dialog was open when Esc was pressed, so Esc closes that dialog and not Settings; confirm.js does not install a second trap (data-focus-trap). Unit and e2e tests added. Tests not run by Tech Lead.

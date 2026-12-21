---
piece: signin-once
role: tech-lead
sha: e8682206
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 14ef477b (1cd5caa6). Delta 14ef477b..e8682206 (6febd5d9, e8682206): a cookie with a partitionKey is never re-set; a Secure SameSite=None session cookie is re-set only when its registrable domain matches a top-level page the panel loaded (noted on will-navigate/will-redirect for the main frame, did-navigate, and the open and navigate ops; in memory, last 50). A missed note fails closed: the cookie ends with the window, as before. LOW: registrableDomain has no public-suffix list, so on shared hosts (github.io, vercel.app, appspot.com, cloudfront.net...) two different sites count as one, and an embedded sibling's partitioned-shaped cookie could be kept unpartitioned; the comment's 'a wrong guess only means a cookie is not kept' is true only in one direction. Fix later with a small private-suffix list or by keeping only cookies whose host equals or is a parent of a top host. Still standing: Security should sign; move the inline confirm to askConfirm when ux-audit-0119 lands. Tests not run by Tech Lead.

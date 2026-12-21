---
piece: voice-input
role: security
sha: 224c4234
verdict: FAIL
date: 2026-12-21
---

Supersedes 38dd3892. The permission rule is accepted: audio-only media, notifications, fullscreen and clipboard-sanitized-write, own page in a Bunny window only. F1 still open: chat.js is unchanged, so the mic does not stop on blur, a hidden page or pointercancel. 10/10

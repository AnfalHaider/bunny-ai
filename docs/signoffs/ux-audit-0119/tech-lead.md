---
piece: ux-audit-0119
role: tech-lead
sha: fbda2391
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 048e2fed (0d0e4390). Read 048e2fed..fbda2391 (716e7d55, 3cd706ff, 5a8a43d2, fbda2391). Esc inside the Settings frame is forwarded by embed.js (not when already handled or composing) and the chat closes Settings only for a message from that frame; a confirm or askPath inside the frame handles Esc itself (preventDefault + stopPropagation), so it closes first and Settings stays (e2e). closeSettings no longer blanks a frame that was reopened while it waited. My nit is fixed: the trap's Esc fallback finds button[data-esc] or .confirm-cancel, and the English fallback no longer presses Done or Back. The connector confirm shows the settings and the exact command, quoting arguments with spaces; a setting whose name looks secret shows dots and the last 4 characters. Dialog, first-run and empty-state words are keys (ux-words.js / say) with es, fr, ar. Nits: a secret passed as a command argument (--api-key ...) is still shown in full; a dialog inside a Settings page that relies on the trap's Esc fallback (no handler of its own) will also close Settings, so give such dialogs their own Esc handler. Merge note: customize.html folder check here is still .catch(() => {}); polish-0119 replaces it with a try/catch that says why a folder failed: keep askPath and that try/catch. Tests not run by Tech Lead.

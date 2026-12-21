---
piece: ux-audit-0119
role: tech-lead
sha: 048e2fed
verdict: PASS
date: 2026-12-21
---

Read 9f54b630..048e2fed (code: confirm.js, focus-trap.js, first-run.js, shortcuts.js, chat.js, settingKeys.js; CSS by token). git grep finds no window.confirm/confirm()/prompt() left in src/ui (install-app.js prompt.prompt() is the browser's install prompt). askConfirm names the action on its button, Cancel has focus and is Esc/backdrop; Delete chat's branch question is one tick box, off by default, and only counts with ok. Settings > Providers opens over the chat from the picker and the empty states; closeSettings re-reads models, Auto's pick and the first-run card. First run: only when no provider was connected and firstRunDone is not set (ordinary setting key); the box is off until a model is connected; ends at the first send or Hide this and saves firstRunDone. Edit: Esc cancels, Ctrl+Enter saves, a failed PATCH keeps the text and says why, double-save guarded. Focus trap: one observer per document (throttled to a frame), inert behind, focus back to the opener, Tab wraps. --danger gone from src/ui; --bad-text/--on-bad in both themes. Nits: the trap's Esc fallback also presses a button named Done or Back (a dialog whose Done saves would save on Esc); readers of the shortcuts list depend on shortcutGroups being kept in step by hand. Not covered: the follow-up commit (Esc inside the Settings frame, translations). Screens against Design's 7e67de1e not compared picture by picture by Tech Lead. Tests not run by Tech Lead.

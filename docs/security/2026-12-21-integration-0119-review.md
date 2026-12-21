# Security review: integration-0119 at 7cc24801

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff.

**Scope.** The integration's own commits on `claude/integration-0119`, plus how its merges were resolved:
- own commits: ed05058a, ce27ff6d, 40079def, 7cc24801;
- merges, from e529f77a on main: rt3-credit-fallback, rt3-try-then-report, leftovers-0119, quickask-no-pcsearch, engines-out-1, agent-like-claude, polish-0119, ux-audit-0119 (at 4c401622), real-window-fixes, signin-once, voice-input, qa-live-tests.

**Rating: MEDIUM.** It's an integration of pieces each signed on its own.

**Verdict: FAIL.** The integration's own work is sound. It fails on two things it carries: the ux-audit-0119 F1, and a gate test that fails.

## The integration's own commits

- **ed05058a: one `holdsPcText`.** There is now one rule in `pcService.js`. It returns true for:
  - any message or step with a flag (`pcSources`, `pcResults`, `pcTainted`, `noAutoLoad`);
  - an older chat's step recognised by its wording (`Searched this PC` / `Searching this PC`, `Read N file(s): `);
  - an older chat's step whose `fullResult ?? result` holds the `FILE CONTENT` marker.

  It's the superset of the two versions (quickask-no-pcsearch's flags plus old-chat wording, and engines-out's flags-only). `handover.js` (both the first-PC cut-off and the per-row "left out" line), `projectContext.js` and the Quick ask web look-up all import this one function.

  So a hand-over never carries PC text, old chats included. `pc-old-chats.test.js` ("ES-1 handover leaves an old chat's PC steps out") and `handover.test.js` (4a ES-1) pass at 7cc24801.
- **ce27ff6d.** One test import moves to `src/server/handover.js`, where engines-out put it.
- **40079def.** `README.md` goes from 839 lines (a doubled leftover from a conflict) back to 420, and the stray `README.md.conflict` file is removed. There's no secret or real-profile content in it.
- **7cc24801.** Clear browsing data now asks through `askConfirm`: Cancel has the focus, and Esc or a click outside cancels. It still sends only `{ op: 'clearData' }`, through the checked `browser:view` route.

## Merge resolutions

- **Hand-resolved code lines** (`git show --cc` on `src`, `electron` and `scripts`):
  - `WINDOW_ONLY_SETTING_KEYS` drops `pcSearchBarAuto`. That's correct: quickask-no-pcsearch removed that setting, and nothing in `src` or `electron` names it any more.
  - The Quick ask `lookupRetry` drops `pcLookupFirst`, as quickask-no-pcsearch intended.
  - The `sessions.js` key list keeps both `shortAnswer` and `pcTainted`.
  - The CSS and import union for engines-out, credit-fallback and polish is plain addition.
- **The two whole-file merges.** 033b894f (signin-once) and 8ae9d244 (voice-input) match their signed pieces once line endings are ignored: `browserViews.js` +59 and `settings.html` +43; `app.js` +26, `media-permission.js`, `transcribe.js` and so on.
- **N1: `app.js` line endings.** `src/server/app.js` is LF on main and on voice-input, but CRLF at 7cc24801: all 10,000+ lines are rewritten. That's not a security issue, but it hides real changes from review and blame. Please restore LF, as quickask-no-pcsearch did for its own files.

## Why it fails

1. **It carries ux-audit-0119 at 4c401622, which I failed.** Its F1: `maskedArgs` hides the argument after any flag containing `auth` or `key`, so `npx -y --no-auth @someone/server-x` is shown as `npx -y --no-auth ••••er-x`. See `2026-12-21-ux-audit-0119-review.md`. The fixed ux-audit must be merged in.
2. **A gate test fails.** `test/quick-ask.test.js:113` still requires `electron/quick-ask.js` to contain `setPermissionRequestHandler`, which voice-input removed on purpose: the bar is now refused by the one shared handler. Please don't just delete the needle; replace it with a check that `quick-ask.js` sets no handler of its own. That the shared handler refuses the bar is already covered by `test/media-permission.test.js`.

## Checks

- **Tests.** I ran `node --test test/pc-old-chats.test.js test/handover.test.js test/project-context.test.js test/pc-bar.test.js test/pc-device.test.js test/engine-leftovers.test.js test/quick-ask.test.js` at 7cc24801: 55/56 pass. The 1 failure is `quick-ask.test.js:106`, the stale needle above.
- **Not run.** I didn't run the full gate or e2e.

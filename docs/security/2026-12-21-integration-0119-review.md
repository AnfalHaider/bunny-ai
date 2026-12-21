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

## Re-check at cd50b097 (supersedes 7cc24801): PASS

Commits since 7cc24801: 1ea3a6c8 (release-note draft, from main), 8531f442, 7d3f205f (merge of main), 692663a2 (version 0.1.19), df732fa8 and cd50b097.

- **The ux-audit masking F1 is fixed** (`src/ui/mask-secrets.js`):
  - A name counts as secret only when it ends with `key`, `token`, `secret` or `password`.
  - A flag takes a hidden value only when it matches `/^--?(?!no-)[\w-]*(key|token|secret|password)$/i`.
  - The next argument is masked only when it is a plain value, never when it starts with `-` or `@` or holds `/` or `\`.

  I ran `shownCommand` at cd50b097:
  - `npx -y --no-auth @someone/server-x` is shown in full;
  - `node --keyboard us server.js` is shown in full;
  - `API_KEY=••••9999 | AUTHOR=me | npx srv --api-key ••••3456`: the key is masked, and `AUTHOR` is shown.
- **The stale test is fixed.** `test/quick-ask.test.js` now asserts that `quick-ask.js` sets *no* permission handler, and that `media-permission.js` does.
- **N1 is fixed.** `src/server/app.js` is LF again, and so are `settings.html` and `attach-files.test.js`.
- **The other test edits follow the signed pieces.** The Claude Code line left `NOT_COVERED` with engines-out. The decline wording is "declined" (agent-like-claude F1).
- **Not security.** df732fa8 restores two CSS rules and removes stray README markers. 692663a2 is the version number.
- **Residual (not blocking).** A plain word straight after a real secret flag is still masked: `npx --api-key evilpkg` shows `••••lpkg`. Most command-line tools read it as that flag's value. The form fields on the page show the arguments in full.
- **Tests.** The gate was running, so I ran only targeted tests: `node --test test/ux-audit-0119.test.js test/quick-ask.test.js test/media-permission.test.js test/pc-old-chats.test.js test/handover.test.js` at cd50b097, 40/40 pass. The full gate result is the Chief's.

## Re-check at 2a1aee88 (supersedes cd50b097): PASS

Commits since cd50b097:
- the mask-paths-0119 commits up to ca7e399c, merged in 649cfca9;
- 17a4496b (QA), merged in 17d09d20;
- 2a1aee88 (e2e specs and five pictures).

**App code.** The only change is `src/ui/mask-secrets.js`, and it's identical to ca7e399c, which I signed (`git diff ca7e399c 2a1aee88 -- src` is empty).

**The request guard.**
- 17a4496b runs `e2e/w0121-engines-states.mjs` with `localGuard: true`. Its one write goes through `app.adminFetch`.
- The gate step "request guard stays on" (`git grep -nE 'localGuard\s*:\s*false' -- src electron scripts e2e`) finds nothing at 2a1aee88; I ran it by hand and it exits 1.
- `localGuard: false` stays only in four unit tests under `test/` (`api`, `helpers`, `plugin-uninstall`, `remote-stay`). The S-1 rule allows that, and `request-guard.test.js` checks the guard is on by default.
- `folderPickerOnly: false` appears in two e2e scripts (`w0115-qaudit`, `w0121-engines-states`). That's the server's plain-browser default; the desktop app sets it to `true` (`electron/main.js:85`). It doesn't turn off the token guard.

**The pictures.**
- I looked at `folder-trust.png`, `project-instructions-changed.png` and `permission-rules.png`. They show invented paths (`C:\bunny-pictures\…`) and generic rules, with no real-profile data.
- Not security: in `project-instructions-changed.png`, the file names in the first column wrap one letter per line.

**Spec edits.** They follow the 0.1.19 wording and controls.

**Tests.** I ran `node --test test/request-guard.test.js test/ux-audit-0119.test.js` at 2a1aee88: 38/38 pass.

## Re-check at 2501f53c (supersedes 2a1aee88): PASS

- **App code.** The first-run card's class names change, in `src/ui/app.css` and `src/ui/first-run.js`: `.fr-n` becomes `.fr-step-n`, and `.fr-chip` becomes `.fr-prompt`. They had collided with the folder-rules card. No server or electron code changes, and a new unit test guards against the clash.
- **Pictures.** I looked at all 3 redrawn pictures: `automation-status.png`, `automation-status-390.png` and `project-instructions-changed.png`. They show invented schedules ("Morning news", garden notes) and invented files (`AGENTS.md`, `CLAUDE.md`), with no real-profile data. The wrapping glitch I noted at 2a1aee88 is fixed.
- **The rest.** The e2e spec edits and `e2e/pictures/scenes.mjs` follow the renames.
- **Tests.** I ran `node --test test/ux-audit-0119.test.js` at 2501f53c: 12/12 pass.

## Re-check at d7db4e7a (supersedes 2501f53c): FAIL

Scope: 82948b51..d7db4e7a. Quick ask follow-up search (`electron/quick-ask-answer.js` `followUpQuery`), `lookupStatus` on the server's `done` (`src/server/app.js`), and the bar's warning cards (`electron/quick-ask/bar.js`). 82948b51 itself is a picture-only redraw of sign-in.png.

What holds:
- **The follow-up query is the person's own words.** `followUpQuery` is built only from the new question and `lastTopic`, and `lastTopic` is only ever set from the question the person typed. No PC text, file names or model output go into it.
- **Quick ask still never touches files.** No change to the files path: `pcLookupFirst` stays refused, and the tests pass.
- **The query goes only to the web search, and the gate is unchanged.** `lookupQuery` is used only for Bunny's own `web_search`, and the request still needs `adminOk` (main process only).
- **`lookupStatus` is an enum at both ends.**
  - The server sets only `'failed'` (the search threw) or `'none'` (the result is exactly "No results.").
  - The answerer accepts only those two values, compared exactly; anything else becomes `''`.
- **Nothing new reaches the model.** The model still gets the same fenced, labelled results, and QV-1 is unchanged.
- **The card text is fixed strings.** The bar's lookup-failed and lookup-none cards are fixed text; `event.message` is not shown for them. `keepAsReply` stores one of two fixed strings.

**F1 (blocking, LOW): the earlier topic outlives the bar session.**
- **Where.** `lastTopic` lives in `createAnswerer`, which is created once for the app's lifetime in `electron/quick-ask.js`. `reset()`, called by `destroyBar` when the bar closes, clears `sessionId` and `detached` but not `lastTopic`.
- **Effect.** After the bar is closed and opened again (a new Quick ask chat), a bare first question such as "and tomorrow?" searches the web with the words of a question from an earlier, closed bar session. That earlier question could have been about anything, including the person's files. Those words go to the search providers in an unrelated new conversation.
- **What was asked.** The query is to be built only from earlier questions "in this bar session".
- **Fix.** Clear `lastTopic` in `reset()` (`lastTopic = ''`), with a test: a bare follow-up after `reset()` searches its own words.

**Pre-existing (not blocking; not from this commit): the server sends `done` twice.** In `src/server/app.js` the turn ends with two `send('done', …)` lines back to back. The first has no `lookupText` or `lookupStatus`; the second has both. The bar copes, because the second overwrites the first, but every chat gets two `done` events. It looks like a merge leftover from ccfc8b66 and is worth removing. It is not a security issue.

**Tests.** I ran `node --test test/quick-ask-followup.test.js test/quick-ask-lookup-server.test.js` at d7db4e7a: 13/13 pass. No test covers a follow-up after the bar is reset.

## Re-check at 056e3645 (supersedes the FAIL at d7db4e7a): PASS

Scope: d7db4e7a..056e3645, 5 files. I reviewed it read-only (git diff), as the release gate was running.

- **F1 is fixed.** `reset()` now clears `lastTopic`, so a new bar chat starts with no earlier topic. The new test in `test/quick-ask-followup.test.js` asks, resets, then asks "and tomorrow?", and asserts the look-up query is "and tomorrow?" itself.
- **The double `done` is removed.** The `send('done', …)` without `lookupText` and `lookupStatus` is gone. The one kept adds only `lookupText` and `lookupStatus`, which are set only on Quick ask's own retry (`textOnly && lookupFirst && adminOk`), so other chats get the same `done` as before, once.
- **More filler words.** "like", "going", "look", "looks", "doing", and the contraction leftovers (s, re, ll, d, t, ve, m) are added. These only decide whether a follow-up borrows the earlier topic, and the query is still only the person's own typed words.
- **Card wording.** "didn't" becomes "did not". It's still a fixed string.
- **Not run.** I didn't run tests: the gate is running on this sha. At d7db4e7a, quick-ask-followup and lookup-server passed 13/13.

## Re-check at 1af00d6f (supersedes 056e3645): PASS

Scope: 056e3645..1af00d6f, 3 files: test and picture files only, no app code. I reviewed it read-only (git diff), as gate4 was running.

- **`e2e/w0115-qaudit.mjs`.** The audit's stand-in internet now also answers `www.bing.com` (an empty page) and `en.wikipedia.org` (no results), so the audit's web search never reaches the real network after DuckDuckGo. The stand-in model also has a "hello" reply. These changes are test-only and make the audit less networked, not more.
- **`e2e/pictures/scenes.mjs`.** The engines-left-over scene fixes the card to whole pixels in the test page. It's a test-only style change.
- **`docs/images/engines-left-over.png`.** I looked at it. It uses the scene's invented sizes (770 MB, Claude Code and Codex) and fixed text, with no real-profile data.
- **Not run.** I didn't run tests, because gate4 is running on this sha.

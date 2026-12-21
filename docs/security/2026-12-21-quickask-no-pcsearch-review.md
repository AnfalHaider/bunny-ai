# Security review: quickask-no-pcsearch at b938b1fd

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder E.

**Scope.** Two commits, 3e7c94e2 and b938b1fd. The branch is cut from 38022af0, not ffcdd473. A diff against ffcdd473 shows about 100 deleted `docs/live-tests` files: those are newer files on main, not this piece. From its own base the piece changes 36 files.

**Rating: MEDIUM.** It removes a feature from the bar and changes how file text from this PC is recognised. The PC rules in a chat are unchanged.

**Verdict: PASS.**

## The bar no longer reaches this PC

- **The server.**
  - `barPc` is gone. The bar is offered only `web_search` and `read_url` (`quickTools`).
  - `chatPc` is `!textOnly && …` (`app.js:3145`), so a bar request never gets the PC system text or the PC tools.
  - A PC tool name from the bar throws "not available in a quick answer". `pcSearch`, `force`, `pcLookupFirst` and `pcTerms` are no longer read: the `pcLookupFirst` retry, which searched this PC on the bar's word, is deleted, and `lookupRetry` takes only `lookupFirst`.
- **Settings.** `pcSearchBarAuto` is removed from `PC_SETTING_KEYS` and from the window-only list.
- **The bar's preload** loses `pcOpen`, `pcShow` and `pcCopy`, and `ask` no longer takes a mode.

## File text from this PC is marked by a flag, not by wording

- **The flag.** `pcService.runTool` writes `pcTainted: true` on every step that adds file text or search results (lines 76, 109, 129), and on what is sent to the page. `holdsPcText` (`pcService.js:16`) now reads only the flags: `pcSources`, `pcResults`, `pcTainted` or `noAutoLoad`.
- **A crafted or missing title can't clear the flag on a new step.**
  - The flag is written by the server where the text enters. A step's title, the model's words or a page's text don't set or clear it.
  - Nothing in `src` or `electron` writes `pcTainted: false`.
- **Old chats (Builder E's point 1).** `sessions.js` marks a saved step on load when it has no flag and its title matches Bunny's own "Searched this PC", "Searching this PC" or "Read N files", or its `fullResult` holds the FILE CONTENT marker.
  - That's the same test the old `holdsPcText` ran on every check, so an old chat is treated as before.
  - Those titles were written by Bunny's own code, not by a model or a page.
  - Every load goes through `normalise`: `get` (line 102), the list (171) and create (193).
- **Who reads the flag.** The ES-1 handover and PC-1 project context both read it through `pcService.js`. `projectContext` also keeps its file-text marker check.

## Older bar chats (Builder E's point 2)

If a Quick ask chat already holds PC text (`quickHoldsPc`), every web look-up in the bar is refused with "Web look-ups are off in this answer because this chat has read a file from this PC. Open it in Bunny to go on." So file text can't be carried out through a page address.

## Main-window handlers (Builder E's point 3): note N1

`electron/main.js:216-220` keeps `pcsearch:open`, `show` and `copy` for the main window. But `allowedSender` still says `isOwn(…) || quickAsk.fromBar(event)`. The bar can't reach them today, because its preload no longer exposes them and the page is context-isolated. But the handlers would still accept a request from the bar.

**N1 (LOW, not blocking): drop `|| Boolean(quickAsk?.fromBar?.(event))`** so the handlers refuse the bar outright. It's one line, and worth taking in this piece.

## Checks

- **Tests.** I ran `node --test` on these files at b938b1fd: 48/48 pass.
  - pc-old-chats
  - pc-bar
  - quick-ask-lookup-server
  - project-context
  - engine-switch
  - pc-notice-f8-4
  - electron-parses
- **`pc-old-chats` covers:**
  - an old search or read step is marked on load, while Bunny's own folder read isn't;
  - the handover and project context leave an old chat's PC text out;
  - an older bar chat holding PC text gets its web look-ups refused.
- **Not run.** I didn't run e2e or the gate.

## Notes (not blocking)

- **N1:** above.
- **N2:** the load-time check reads `m.fullResult` only, where the old check read `m.fullResult ?? m.result`. An old read step always had a "Read N files" title or kept `fullResult`, and `result` holds names only. So no old chat I can see is missed. Adding `?? m.result` would make it identical to the old check.

## Re-check at 725aedeb (supersedes b938b1fd): PASS

- **N1 is done.** `electron/main.js` `allowedSender` for `pcsearch:open`, `show` and `copy` is now `isOwn(…)` only, so the bar is refused outright. This is covered in `pc-bar.test.js`, and the wiring assertion in `pc-open.test.js` is updated.
- **N2 is done.** `legacyPcStep` reads `m.fullResult ?? m.result`, which matches the old check. `pc-old-chats` adds a step with FILE CONTENT only in `result`.
- **Line endings.** They are put back to main's. `git diff --ignore-cr-at-eol --stat b938b1fd 725aedeb` lists 5 files, +16 −6. No other content changed.
- **Tests.** I ran `node --test test/pc-bar.test.js test/pc-open.test.js test/pc-old-chats.test.js test/quick-ask-lookup-server.test.js test/electron-parses.test.js` at 725aedeb: 21/21 pass.

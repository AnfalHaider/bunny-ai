# Security review: design-pass2-0119 at eb5c2dc0

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder E.

**Scope.** On integration-0119 at 2501f53c:
- 2501f53c..15722896: 27 files, +390 −64;
- 15722896..eb5c2dc0: 7 files, +65 −7.

The changes are UI under `src/ui`, e2e specs, a walk script, and redrawn pictures. `git diff --stat` lists no files under `src/server`, `src/shared` or `electron`. I wrote the review of 15722896 first and didn't sign it; it is folded in here.

**Rating: LOW.** It's UI text and layout only.

**Verdict: PASS.**

## The points asked

- **Connector safety words (Customize).** The Connectors tab shows one line, "Connectors are checked before they run, and every call is checked again", plus a "How connectors are checked" link. The link opens the full text (public-https rule, the fingerprint card, "Trust read-only labels"), which is unchanged word for word. That block now shows only on the Connectors tab.

  The controls that matter before adding a connector are unchanged:
  - the install card with the exact source and fingerprint;
  - the "Add this connector?" dialog with the exact command (`askConfirm` and `shownCommand`).

  So the warning that decides the yes is still in front of the person at the moment they add a connector.
- **Brave (Settings).** The visible text still says "Bunny sends your searches to Brave when a key is set", and that the key is sent only to Brave. The fuller "Where do my searches go?" disclosure moved into a `<details>`, word for word.
- **Leftovers delete.** `engine-leftovers.js` now uses `askConfirm`: Cancel is focused, Esc and a click outside cancel, and the action is named "Delete". The "This can't be undone…" line is kept. It still POSTs `/api/engines/cleanup` with `confirm: true` only after a yes.
- **Permissions.** The rule list, tabs, editor and "Try a command" are unchanged.
  - At 15722896, four explanation paragraphs were folded under "How rules work".
  - My N1 is done in 069f3383: "A guard rail, not a sandbox" (what rules don't cover: custom tools, connectors, computer-use typing, browser tools, schedules, `cmd /c` wrappers) is back above the fold, word for word. The other three stay folded.
  - The redrawn `docs/images/permission-rules.png` shows this with invented rules only.

## Other changes (eb5c2dc0)

- Disabled buttons in Settings rows use a dim token colour instead of transparency, for contrast. That's CSS only.
- The schedule interval wording follows the page language (`everyText(minutes, pageLang())`). It's text only.
- An e2e test for the first-run folder button, and a walk-script update.

## Note (not blocking)

**N2.** The "Try another model" help now names the neutral hosts Bunny contacts after a failure (`www.gstatic.com`, `cp.cloudflare.com`, `captive.apple.com`). That's good disclosure. It should match `probeNetwork`'s list if that list changes.

## Checks

- **Tests.** I ran `node --test test/schedule-text.test.js test/ux-audit-0119.test.js` at 15722896 and again at eb5c2dc0: 14/14 pass both times.
- **Pictures.** I looked at `permission-rules.png` at eb5c2dc0.
- **Not run.** I didn't run e2e.

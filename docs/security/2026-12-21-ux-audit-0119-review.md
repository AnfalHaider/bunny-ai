# Security review: ux-audit-0119 at 048e2fed

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder D.

**Scope.** Two commits on 9f54b630; 23 files.

**Rating: MEDIUM.** The new dialog now carries two approvals: adding a connector that runs a program on this PC, and Undo of file changes.

**Verdict: PASS.**

## No approval by default

`src/ui/confirm.js` `askConfirm`:

| How the dialog can be answered | Result |
|---|---|
| Focus when it opens | On **Cancel** (`cancel.focus()`), so Enter or Space with no other move answers Cancel |
| Esc | Cancel (the dialog's own handler, which runs first) |
| Esc, fallback | The focus trap presses the button named Cancel |
| A click on the backdrop | Cancel |
| Tab | The trap keeps focus inside the dialog, so the page behind can't be clicked |

- **The action button** has its own name ("Add connector", "Delete chat") and is only ever pressed by a click or by Enter after moving to it.
- **A tick box** (for example, discarding a branch) is off by default, and `ticked` counts only when the answer is yes.
- **Text is set through `textContent`**, including `code`, so nothing in a title, line or program can add markup or buttons.
- **No system `confirm()`** is left in `src/ui` or `electron`.
- **No shortcut approves anything.** The new key handling is the shortcuts list (display only) and the message editor's Esc and Ctrl+Enter (save and resend).

## The program shown is what runs

`automation.html:300-317`: `shown = [command, ...args].join(' ')` is built from the same `command` and `args` that are then sent to `POST /api/mcp`. That's the same as the old `confirm()`, now in a code block. The person typed those fields on this page themselves.

## Checks

- **Tests.** I ran `node --test test/ux-audit-0119.test.js` at 048e2fed: 5/5 pass.
- **Parse.** `node --check` passes on `confirm.js`, `focus-trap.js`, `chat.js`, `shortcuts.js` and `first-run.js`.
- **The e2e** (`ux-audit-0119-b.spec.js`) checks that Cancel has the focus and that Esc cancels. I didn't run e2e.

## Notes (not blocking)

- **N1 (pre-existing, LOW).** The connector dialog leaves out two things:
  - The environment lines typed in the form aren't shown, although `NODE_OPTIONS` or `PATH` can change what actually runs.
  - Arguments with spaces are joined without quotes, so `"a b"` reads the same as `a` `b`.

  Show the env lines under the program, and quote any argument that contains a space.
- **N2.** The e2e covers focus and Esc but not Enter on first open or a click outside. Add both, on the connector dialog.

## Re-check at 3cd706ff (supersedes 048e2fed): PASS

Two commits: 716e7d55 and 3cd706ff.

- **N1 is done.** The connector dialog shows exactly what runs: each environment line as typed (`KEY=value`), then the command, with any argument that holds a space in quotes. Masking secret values is said to follow in a separate commit. It's display only: the values are the person's own, typed on this page.
- **N2 is done.** The new e2e test checks that Enter on a freshly opened dialog cancels, and so does a click outside the card (`ux-audit-0119-b.spec.js:148-163`).
- **The Esc fallback.** The focus trap now presses only Cancel, Close or Not now; Done and Back are no longer matched.
  - The match is on English text. In a translated page it may find no button, and then Esc does nothing in that fallback. That fails safe, and `askConfirm`'s own Esc handler still cancels.
- **Esc from the Settings frame.** `embed.js` posts `{ type: 'bunny:escape' }` to `location.origin` only. The chat page acts only when `e.source` is the Settings frame's own window, and it only closes Settings.
- **Translations** (`i18n-agent.js`, `ux-words.js`) are text only. The dialog still sets it through `textContent`.
- **Checks.** I ran `node --test test/ux-audit-0119.test.js` at 3cd706ff: 6/6 pass. `node --check` passes on `confirm.js`, `focus-trap.js`, `chat.js`, `embed.js`, `i18n-agent.js`, `ux-words.js` and `first-run.js`. I didn't run e2e.
- **Note (not blocking).** The Esc fallback would be sturdier matching the `confirm-cancel` class or a `data-cancel` attribute rather than English text.

## Re-check at fbda2391 (supersedes 3cd706ff): PASS

Two commits: 5a8a43d2 and fbda2391.

- **Masking (5a8a43d2).** In the connector dialog, an environment setting whose name contains `key`, `token`, `secret`, `password` or `auth` is shown as `NAME=••••` plus its last 4 characters. A value of 4 characters or fewer shows only dots. Every other setting, and the command, stay exact.
  - It's display only. The values sent are unchanged, and they're the person's own, typed on this page.
  - A secret under a name without those words is still shown in full. That's acceptable: it's on the person's own screen.
- **The Esc fallback (fbda2391).** It now clicks `button[data-esc]` or `button.confirm-cancel` first, and uses the English words only as a last resort. That closes my earlier note. The one `data-esc` button is the shortcuts list's Close (`shortcuts.js`). So Esc can still only cancel or close; nothing marked with it confirms or deletes. A Spanish-page e2e test covers it.
- **Tests.** I ran `node --test test/ux-audit-0119.test.js` at fbda2391: 6/6 pass. I didn't run e2e.

## Re-check at 4c401622 (supersedes fbda2391): FAIL

- **Esc in Settings (`embed.js`) is fine.** The Settings frame now installs the focus trap. It reads whether a dialog was open in the capture phase, before the dialog's own handler, and in that case doesn't forward Esc to close Settings. Esc still only cancels or closes.
- **Masking moved to `mask-secrets.js`** and now covers arguments too: `--flag VALUE`, `--flag=VALUE` and `KEY=VALUE`.

### F1 (blocking): masking can hide the program that runs

`maskedArgs` treats any flag whose name *contains* `key`, `token`, `secret`, `password` or `auth` as taking a secret value, and masks the next argument. I ran `shownCommand` at 4c401622:

- `npx -y --no-auth @someone/server-x` is shown as `npx -y --no-auth ••••er-x`;
- `node --keyboard us server.js` is shown as `node --keyboard •••• server.js`.

**Why it matters.** This dialog exists so the person sees exactly which program will run before saying yes. A pasted connector config (say, from a web page) can put a harmless-sounding flag such as `--no-auth` or `--authorize` in front of the package. The package that actually runs is then shown as dots. The same over-match hits `KEY=VALUE` names such as `MONKEY` or `KEYBOARD_LAYOUT`.

**Required:**
- **A flag takes a hidden value only when its name *ends* with a secret word.** Use something like `/^--?(?!no-)[\w-]*(key|token|secret|password)$/i`, which matches `--api-key`, `--token`, `--client-secret`, `--password` and `--access-token`. `auth` alone doesn't count, and `--no-…` never does.
- **Even then, show the next argument in full when it looks like a program, package or path** rather than a value: it starts with `-` or `@`, or contains `/` or `\`.
- **Apply the same end-anchored rule** to `--flag=VALUE`, `KEY=VALUE` and environment names (for example `API_KEY`, `GITHUB_TOKEN`, `DB_PASSWORD`; not `KEYBOARD`).
- **Tests:** add `--no-auth @pkg`, `--keyboard us` and `--api-key sk-…` (masked).

### Checks

- I ran `node --test test/ux-audit-0119.test.js` at 4c401622: 7/7 pass. The examples above are from running `shownCommand` on that same commit.

## Re-check at cd50b097 on integration-0119 (supersedes 4c401622): PASS

The F1 fix landed on the integration branch in cd50b097 (`src/ui/mask-secrets.js`): only names that end in a secret word count, and a package or path is never masked. The details and the `shownCommand` run are in `2026-12-21-integration-0119-review.md`. The tests pass: `ux-audit-0119.test.js` is part of the 40/40 run there.

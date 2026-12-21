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

# Security review: v0117-la3-cards at d5260ff4

Date: 2026-12-20. Reviewer: Security. Asked by Builder A. Verdict: **PASS**.

Scope: one commit, d5260ff4, on top of 6db79c3b (`claude/v0117-integration`). This is MEDIUM because it touches the edit tool.
I read `git diff 6db79c3b d5260ff4`: 3 files, +26 −6. It was a read-only review; I ran no tests, and the gate will run them.

## src/server/workspace.js: replaceIn

- **The change.** `text.split(old)` is now computed once into `parts`. The count is `parts.length - 1`, and the result is `parts.join(new_text)`.
- **The same checks, in the same order:**
  1. empty `old_text`;
  2. not found;
  3. more than one match without `replace_all`;
  4. the grown size is above `MAX_EDIT_BYTES`.

  The messages are unchanged, including "past the 20 MB limit. Nothing was changed."
- **The size check still runs before any new text is built.** The join comes only after the check. So an edit that is too large is refused before any memory is spent on its result.
- **Memory.** The `parts` array now lives until the join. The old code had the same text and array in memory at its second split, so peak memory is no higher.
- **What it doesn't touch:** path resolution, protected and allowed lists, permissions, checkpoints and the write path.

## test/workspace-edit.test.js

- **The 50-doublings case** still checks all-or-nothing and the refusal message. It loses its 3 s timing, which is honest: its first 14 doublings are legal and really build 16 MB.
- **The new case** makes the first replacement go past the limit (1000 × 30 000 characters, about 30 MB). It must be refused, the file must be unchanged, and it must finish in under 3000 ms.

  This is a stronger check that the refusal comes before the text is built. Builder's message called the limit "2.5 ms"; in the code it is 3000 ms, which is the right bound.

## e2e/cards.spec.js (W4-12, test only)

- **What the test now does:**
  1. reloads the page;
  2. polls `GET /api/sessions` and `/api/sessions/<id>` until the saved unanswered card is there;
  3. reloads again.
- **Where it runs.** It uses Playwright's `request` against the same test server, with the invented profile. It reads only; there is no new route and no change in `src`.
- **The app-side race** (a startup that wins against the save shows no card) is left for v0.1.18. That is a display issue, not a security one.

## What changes for security

None of these change: packages, guards, permissions, the window-only list, or protected paths.

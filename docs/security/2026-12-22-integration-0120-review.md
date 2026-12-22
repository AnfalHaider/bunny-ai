# Security review: v0.1.20 integration at 07448e76

Date: 2026-12-22. Reviewer: Security. Asked by Builder D, on `claude/integration-0120`.

**Rating: HIGH** (approvals, the Auto judge, typed limits, process input). The owner's go is the v0.1.20 live-test delegation on main c9a46f86.

**Verdict: PASS.**

**What's in it.** The integration contains P0 b1705544 and pieces A to H. My earlier sign-offs are for piece C 0434a7d7, piece D f5871d80 (FAIL only on the P0 lines, now fixed), and piece E e0c97d6f. This review covers the P0 fixes and the `app.js` wiring that joins the pieces.

## The P0 findings

- **W-P1: met.** `askPermission` (`app.js:3452`) takes the scope from the answer: an object with `ok.kind` gives `'reply'` when `ok.kind.thisReplyOnly`, else `'chat'`; a plain Allow gives `'once'`. `ok.kind` is the server's `pending.kind` (F9). Test: harness-seam "a plain Allow is once".
- **W-P2: met.** The taint card (`:4462`) asks every time, with no `priorAllow` and no `f9.covered`, as in 0.1.19. `priorAllow` stays only at the mode and rule cards, where `f9.covered` already was. Test: harness-seam "the taint card never takes an earlier Allow".
- **N6 (piece C): met.** Messages before the oldest kept key count as already read (Builder D's 600-message test).

## The piece E wiring

- **process_input** (`runProcessInput`, `:3592`):
  - It is dispatched before every mode, rule, ledger, judge and taint path (`:4451`), and always shows its own card. That card uses `askPermissionRaw`, so nothing is recorded.
  - It is refused without a folder, in a scheduled run, in Plan mode, and for a request from a device (W3).
  - **A secret** comes only from a masked question card. The model's `text` is ignored. The window shows "(hidden)" afterwards (`ui/chat.js:2272`, `:2283`). The step is logged with empty content, the answer isn't appended to the chat, and the program's echo is redacted (e0c97d6f) (W2).
  - **A non-secret** card shows the exact text that will be typed.
  - `processes.write` checks the owner. Only a program started with `interactive: true` (`:4241`, from `agentTools.js:76`) takes input (W4).
- **preview_folder** (`runPreview`, `:3620`):
  - Code chat only. The root is the server's `workspace.root`. A `path` from the model is only a subfolder, checked inside the root on the real path.
  - The address carries the 128-bit token.
  - It closes at reply end (`res.once('close')`, `:2987`), chat delete (`:2542`) and server close (`:5483`).
  - `browser_open` refuses another chat's preview port on any loopback name (`:4454`). With the token, another chat couldn't use the address anyway (W1).
- **Panel guard.** `browser_open` and `browser_read` mark the chat (`:4504`); `computer_screenshot` is refused while marked (`:4263`); the mark clears at reply end.
- **Prompt check.** `run_command` stopping at a prompt gives `WAITING_COMMAND_ERROR` (`workspace.js`). This is functional only, with no new privilege.

## Piece G: folder notes

- **Where notes live.** `saveScoped` writes to the profile (`<dataDir>/folder-notes/<sha256 of the real path>.md`), never into the folder, so a cloned repository can't plant notes. `loadScoped` is gated on memory off, a private chat, a device and a scheduled run, and is marked as "data, not instructions", capped at 40 lines and 3000 characters.
- **N-G1 (non-blocking, fix in 0.1.21).**
  - `remember` is offered whenever memory is on (`:3222`). That includes a private chat and a scheduled run, and `saveScoped` doesn't apply its own `closed(ctx)` gate. So a private chat, or a scheduled prompt, can write a folder note that a later person's chat in that folder loads.
  - The global `remember` already behaves this way (it's not new here). The folder path also skips the `looksSecret` filter that `suggest_project_memory` uses.
  - Fix: apply `closed(ctx)` in `saveScoped` (and the same gate for global `remember`), and refuse secret-looking text.

## Checks

- **Tests.** I ran `node --test test/integration-e-0120.test.js test/piece-e-0120.test.js test/approvals-0120.test.js test/harness-seam.test.js test/piece-c-0120.test.js` at 07448e76: 71/71 pass. I didn't run the gate; Builder D reports the full unit run as 2363 pass, 0 fail.
- **Not reviewed here.** Piece F's own wiring lines. Builder D offered to send them separately; they need my review before release.

## Addendum: piece F and the codeReady module (same sha, 07448e76), read-only while the gate runs

Asked by the Chief of Staff. Builder D confirms that piece F (c831e156, merged unchanged) has no `app.js` lines.

- **`chat.js`.**
  - With `onRetry`, round 0 is retried on a busy provider. Helpers, titles and the judge still give up at once.
  - A 400 or 422 (or an error naming `tool_choice`) on a request that forced a tool is sent again once without `tool_choice` (`:143`).
  - Nothing here reaches a tool, a path, a card or a permission. Dropping `tool_choice` only removes a nudge; no tool is run by it.
- **`codeReady.js`** is the one reader. `toolSet.js` and `approvals.js` wrap it, and a failed record wins.
  - `codeReady.json` ships in the app and is written only by piece H's eval; the picker and Auto only read it.
  - Its security effect is the judge-model choice in `approvals.js`, which I passed in piece D (1e1262b7, 8a97f0c8).
- **The picker UI** shows data only.
- **Verdict unchanged: PASS.** N3 (a help line about pasted text) and N-G1 are still open, non-blocking, for 0.1.21. I ran no tests, because the gate is running.

## Re-check at d5ea3ed8 (supersedes 07448e76): PASS

The branch fast-forwarded to Builder B's `claude/fix-ah-0120`. `git diff 07448e76 d5ea3ed8` touches five files and no `app.js` lines.

- **`scripts/model-eval`: stricter.**
  - The eval profile sets `confineCommands: 'always'`, and the script refuses to run off Windows, where commands can't be confined.
  - The headless driver answers "No" to any "Couldn't confine" card and records a hard stop, so a weak model's command never runs unconfined on this PC.
  - The other cards it allows belong to the invented work folder. `normaliseModelId` is now the shared `normModelId`.
- **`toolSet.js` `ABSOLUTE_PATH`: narrower.**
  - A drive letter preceded by a letter (the `s:/` in `https://`) is no longer read as a PC path.
  - This only decides whether the PC tools are offered for a request, so narrowing it can't widen anything.
- **`toolSet.js` small profile: no effect yet.**
  - The tools it drops are recorded in `state.deferMore` and `state.deferredDefs`. Nothing reads either yet.
  - They are tools that were already in the offered list (after the PC and artifact filters), and any call still goes through the full permission path.
  - When a loader starts reading them, find_tools must keep its existing exclusions (PC and artifact tools).
- **Tests.** I reviewed read-only and ran none, because the Chief's gate may be running. Builder D reports the four affected test files at 51/51.
- **Verdict: PASS.** Still open, non-blocking, for 0.1.21: N3 and N-G1.

## Re-check at 7899e539 (supersedes d5ea3ed8): PASS, the release candidate

7899e539 descends from d5ea3ed8 by fast-forward (`git merge-base --is-ancestor` confirms it). `git diff d5ea3ed8 7899e539` touches two files, +1/−19:

- **`toolSet.js`** removes the unused `state.deferMore` and `state.deferredDefs`. The small profile goes back to `list = kept`, as at 07448e76. The tools it leaves out are deferred by `app.js` behind `find_tools`, with its PC and artifact exclusions, which I passed at 07448e76. My find_tools condition at d5ea3ed8 no longer applies.
- **`test/piece-a-0120.test.js`** loses the matching test.
- **The rest is as at d5ea3ed8:** model-eval forced confinement, the hard stop on "Couldn't confine", Windows only, the shared normaliser, and the narrower `ABSOLUTE_PATH`.
- **Tests.** I reviewed read-only and ran none, because the gate follows. Builder D reports 50/50 on the four affected test files.
- **Verdict: PASS.** Still open, non-blocking, for 0.1.21: N3 and N-G1.

## Re-check at 4d17afaa (supersedes 7899e539): PASS, the final candidate

4d17afaa descends from 7899e539 and contains 99c10230 (both checked with `git merge-base --is-ancestor`). `git diff 7899e539...4d17afaa` touches 8 files, +59/−16, in two parts. Each part also has its own note and sign-off:

- **The model line (99c10230, `model-line-0120` PASS).** UI wording, the provider's name on the model line (rendered with `textContent`), Code-ready notice wording, a CSS contrast token, and test assertions. Which models Auto may use is unchanged. No server or permission path is touched.
- **The eval guard (4d17afaa, `eval-guard-0120` PASS).** `scripts/model-eval` now starts the app with `apiToken` from `makeToken()` and sends `x-bunny-token` on every call, so the request guard is on. `localGuard: false` is left only under `test/`, which the gate allows. The key comes only from `BUNNY_EVAL_KEY`, and confinement with the hard stop is unchanged.
- **Tests.** I ran `node --test test/model-eval-0120.test.js test/request-guard.test.js` at 4d17afaa: 39/39 pass. The Chief's gate runs on this sha.
- **Verdict: PASS.** Still open, non-blocking, for 0.1.21: N3 and N-G1.

## Re-check at 29f7a60c (supersedes 4d17afaa): PASS, the final 0.1.20 candidate

`git log 4d17afaa..29f7a60c` has four commits, with no `src` or `electron` changes:

- **e48f6f24:** an e2e spec gets the required `run_subagent` title.
- **36ba0c91:** the `plist` override (dev-only, build time; GHSA-rwwr-mcmf-whxp).
- **1035db13:** 7 help pictures redrawn from the invented profile.
- **29f7a60c:** the version is 0.1.20 in `package.json` and `package-lock.json`. `git diff 1035db13 29f7a60c` changes only those three lines.

The first three are reviewed in `2026-12-22-gate-deps-pictures-0120-review.md` (PASS). The verdict for the integration is unchanged.

- **Tests.** I reviewed read-only and ran none, because the Chief's full gate runs on this sha.
- **Verdict: PASS.** Still open, non-blocking, for 0.1.21: N3 and N-G1, and an exact pin for `plist`.

## Re-check at d7854663 (supersedes 29f7a60c): PASS, the final 0.1.20 candidate

d7854663 descends from 29f7a60c (checked with `git merge-base --is-ancestor`). It adds 523ac713 (`"plist": "5.2.2"`, an exact pin, with the lockfile unchanged) and d7854663 (the OM-1 test expectation). There are no `src` or `electron` changes. OM-1, which fails at 29f7a60c, passes here (see `2026-12-22-gate-deps-pictures-0120-review.md`).

- **Tests.** I reviewed read-only while the Chief's gate runs on this sha.
- **Verdict: PASS.** Still open, non-blocking, for 0.1.21: N3 and N-G1.

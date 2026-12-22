# Security review: v0.1.21 release base, b997110f

Date: 2026-12-22. Reviewer: Security. Asked by the Chief, on `claude/loop-0121-round3` at b997110f. The owner gave the release word in the Chief's chat. The release sha adds only the version, notes and help on top of this.

**Verdict: PASS. Nothing blocks 0.1.21.**

b997110f merges two lines:
- **Harness:** `claude/loop-0121-harness`, up to 0223ca2b.
- **The write limit:** `claude/loop-0121-limits-r4` at 9c4cabf4 (L6, signed PASS in `2026-12-22-loop-0121-l6-review.md`).

Earlier Security sign-offs on the harness: L3 at 254efd27 and L5 `append_file` at 5a87713f. This note covers the harness code not seen before, plus the merge.

## Harness: 254efd27..849b3a49 (cf4b59af, 36e5736d, 84fb6e21, 849b3a49)

- **L1 (cf4b59af, 84fb6e21): the task list and nudges.**
  - These decide when a step is ticked and when the model is nudged. They read Bunny's own records; they never run, write or grant anything.
  - The old rules-file guard is now a note (`checklist.js`). It used to refuse a write to `rules.txt` and steer the model to AGENTS.md. Now the write goes ahead and the model gets a note, only when the person's own words ask for rules Bunny should follow.
  - Every write still goes through the card, the limits and the rules.
- **L3-b (84fb6e21): the write is settled before the card.**
  - `workspace.tidy` only strips line numbers copied from a read. It changes `content` for write_file, or `old_text` and `new_text` for edit_file and multi_edit. It never changes `path` and never touches a command.
  - The run gets `tidied: true` and saves exactly what was shown. My open note L3-b (the card showed numbers that were not saved) is closed.
- **L4 (36e5736d, 849b3a49): pictures and capabilities.**
  - `alreadyHave` (`capabilityHelp.js:30`) can only withhold a capability card, and only once per capability per reply. It does so when the need is purely to read something that `read_file` or `read_url` already does. Computer use, Code mode and every other grant still go through `askCapability`; nothing here grants anything.
  - Asking about "my screen", an action, an app or how something looks always gets the card (ad021edd).
  - `unreadClaim` and the type-out check in `askGate` only nudge the model or refuse a question. A file they name is then read with `read_file`, which keeps its usual folder and permission checks.

## Harness after L5: 5a87713f..0223ca2b (ad021edd, e212779c, 0223ca2b)

- **Settling now comes FIRST (ad021edd, `app.js:4423-4428`).** It now runs before `checkArgs`, the typed limits (including the L6 card), the rules, Auto's judge, the card and an Allow record. All of them see the settled text.
  - `checkArgs` runs after it and only repairs types and enum spelling, so the card, the checks and the run all have the same arguments.
  - So **what runs cannot differ from what the card showed**.
  - `append_file` is not settled (it has nothing to settle). Its card shows the lines exactly as added.
- **Repeated reads are remembered per agent (e212779c, `afterTool.js`).** A helper's read is never "shown above" to the main model, and the reverse doesn't happen either. When a helper's conversation is cut, only its own reads are forgotten.
  - The replacement result is Bunny's own short text, so it only ever removes file content. Secret checks and the PC taint mark still apply to the reads that do send content.
- **append_file fixes.**
  - "after" now matches a whole line only and inserts at that line's own ending (my L5 notes N1 and N2).
  - The 20 MB cap now applies to the added text and to the resulting file, with nothing changed on refusal (N3).
  - The help text in `permissionRules.js` now names append_file.

## The merge b997110f (only `app.js` differs from the two parents)

`git diff 0223ca2b b997110f -- src/server/app.js` shows only the L6 hunks, exactly as signed at 9c4cabf4:
- the question route returns 403 for a device or remote caller on a window-only card and tags the answer `from`;
- `askQuestion` takes `windowOnly` and adds `fixed`;
- `harnessCtx.ask`;
- the import of `leftAloneNote` and the end-of-reply note.

The merge keeps the harness's settling before the checks (`:4427`). In `harness/limits.js`, `WRITE_TOOLS` includes `append_file` (`:14`), so the typed limit and the L6 card cover it.

## Open, non-blocking (for 0.1.22)

- **The "file" wording fix is not in 0.1.21** (95a97ca3 and 2d036f4e, signed PASS). In 0.1.21, "Don't touch the .env file" is read as "touch nothing". That's stricter than meant, not looser.
- **L5 N4 (existing):** AGENTS.md, CLAUDE.md, .npmrc and .envrc aren't on the `RUNS_LATER` list in `allowKinds.js:18`, so "Allow edits in folder/" covers them without a card. The L6 card already warns for them. Add them to `allowKinds.RUNS_LATER` too. AGENTS.md matters more now that the rules note sends rules there.

## Tests

At b997110f, I ran `node --test` on these 12 suites: folder-first-0120, limits-card-0121, limits-else-0121, loop-0121-app, loop-0121-append, loop-0121-capability, loop-0121-harness, loop-0121-lines, loop-0121-review, permission-rules-app, permission-rules and piece-c-0120. 192/192 pass.

The full gate wasn't run here; it is Release Ops' and the Chief's to run on the release sha.

## Re-check at d758d113, `claude/release-0121` (supersedes b997110f): PASS

`git diff b997110f d758d113` changes only `package.json` and `package-lock.json`: the version goes from 0.1.20 to 0.1.21, in three lines. No dependency changes, no code. Everything signed at b997110f holds.

If notes or help commits follow, they need a new sign-off on that sha. Docs-only commits push without one.

## Re-check at 6eb36eb2, `claude/fix-0121-summary` (supersedes d758d113): PASS

Scope: `git diff d758d113 6eb36eb2` (1f2f4f5f and 6eb36eb2). It changes `repeatedText.js`, `harness/checklist.js` and `harness/askGate.js`, plus tests.

**First pass, at 1f2f4f5f: CHANGES (S1).** An earlier summary with no "Left:" line was cut all the way to the next "Changed:", which removed any warning or Bunny note in between. An earlier "Left:" item was also dropped even when the last summary didn't repeat it.

**At 6eb36eb2, those are met.** Can a warning, a refusal or a true "not done" still vanish? No.
- **A summary is now only an unbroken run of label lines.** It starts with "Changed:" and holds at least one more label (Checked, Not checked, Left), plus list items or indented lines under them. One blank line is crossed only right before another label.
- **What can't be cut:**
  - A warning, any prose line, a lone "Changed:", and code inside ``` or ~~~ fences.
  - Bunny's left-alone line, which is added after the trim (`app.js:5096`, after `:5058`).
  - Tool refusals, which live in the step records, not the reply text.
- **An earlier "Left:" block goes only when** it says nothing ("nothing", "none") or when each of its items is in the last Left, ignoring case, spaces and end punctuation. Otherwise it stays.
- **N1 is met.** Only a real "not sure" answer counts as a question asked; a skipped card or an ended reply doesn't.
- **The checklist trim** cuts only a trailing ", and when/once/if…", so "deploy when the build is green" keeps its condition.

**Note (non-blocking, for 0.1.22):** an earlier "Not checked:" line, or a list item under "Checked:" (such as "- could not run the tests"), is still dropped with its summary, even when the last summary doesn't say it. That was already true at d758d113, and this change narrows the cut. Treat "Not checked:" like Left (keep it unless the last summary repeats it).

**Tests.** I ran `node --test` on fix-0121-summary, loop-0121-review, loop-0121-harness, limits-else-0121, limits-card-0121 and loop-0121-append at 6eb36eb2: 100/100 pass.

**Update:** the Chief took the summary trimming out of 0.1.21 after Tech Lead showed that a reply in two parts lost its first part. 6eb36eb2 is not the release; the next section replaces it.

## Final: 3925cd57, `claude/release-0121-final` (supersedes 6eb36eb2 and d758d113): PASS

3925cd57 is 1bdfafd5 plus the docs commit with the release notes. Three checks against the commits already signed:
1. `git diff d758d113 3925cd57 -- src/server/repeatedText.js` is empty: the summary trimming is exactly as at d758d113.
2. `git diff 6eb36eb2 3925cd57 -- src/server/harness/askGate.js src/server/harness/checklist.js` is empty: only a real "not sure" answer counts as asked, and only a trailing ", and when/once/if…" is cut from a step. Both were read above.
3. Against d758d113, `src` changes only in those two files: askGate.js +1 line, checklist.js +5/−2. The other changes are `test/fix-0121-summary.test.js` and `docs/releases/v0.1.21-notes.md`.

So no new code path can hide text, and nothing can open a file or loosen a limit.

**The release notes, "Follows your limits".** Each claim was checked against the code:
- "Changes the files you name… protects the rest": `foldRule` with `allowMode` (L6). True.
- The card: "that one file, for that one reply, and only from the app window on your PC", at most three a reply (`offerCard`, the 403 route, `MAX_CARDS`). True.
- "A file you protect by name never gets a card. Neither do files that usually hold passwords or keys" (`protectedByName`, `isSecretPath`). True.
- ".env can now be protected by name. Before, 'don't touch .env' was not enforced" (`FILE_TOKEN`). True.
- "The reply ends with a list of them, written by Bunny itself" (`leftAloneNote`, after the reply). True.
- "If a limit can't be checked file by file, Bunny says so" (`unapplied`, on the chip). True.
- "'Don't use any tools' is followed": with `noToolsAsked`, `app.js:4909` sends no tools at all. True.
- The Known limits are accurate: "the .env **file**" can protect everything (stricter), and "only change the header in index.html" is limited by whole file.

**One claim is wider than the code (docs, non-blocking).** "Protects the rest" doesn't say what the chip says: the limit covers Bunny's own file tools and commands whose text shows a file being written, not what a program Bunny runs does inside. Add one line under Known limits: "A limit covers Bunny's own file changes and commands that plainly write a file; it can't see what a program Bunny runs changes inside." It is docs-only, so it can go on top without a new sign-off.

**Tests.** I ran `node --test` on fix-0121-summary, loop-0121-review, loop-0121-harness, limits-else-0121, limits-card-0121 and loop-0121-append at 3925cd57: 94/94 pass. That's fewer than at 6eb36eb2 because the trimming tests went with the code.

**The gate** (`node scripts/gate.mjs`) is pending: it runs on 3925cd57 after the lab. This sign-off covers the code review and the targeted suites; the gate's output belongs in the release record.

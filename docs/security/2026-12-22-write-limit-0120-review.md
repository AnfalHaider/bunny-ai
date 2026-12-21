# Security review: typed write limit (v0.1.20) at cde7a4af

Date: 2026-12-22. Reviewer: Security. Asked by Builder D, on `claude/fixes-0120`.

**Rating: HIGH** (a new file-write control). It needs the owner's go as well as this review. I found no owner's go for the write limit on the board or in the plans.

**Verdict: FAIL.** The idea is sound, and it fails safe in the common case. But the check runs on the path as spelled rather than the path that gets written, and it reads every user-role message as the person's own.

## What it does

- **The rule.** `parseWriteRule(typed)` (`src/server/writeLimit.js`) turns "do not change / modify / edit / fix / touch X", "do not write code" or "read-only" into a per-chat rule. A later "you can edit the code now" lifts it.
  - A broad rule allows writes only to the outputs the words name.
  - A named-file rule refuses those paths.
- **Where it's enforced.** `writeRefusal` runs inside `insideEdit` (`workspace.js:319`), so it covers write_file, edit_file, multi_edit, download_file and the three Office tools (`makeOffice`, `workspace.js:598`). The early Office check in `app.js:4490` is extra; the real one is `insideEdit`.
- **`.bunny/`** is always allowed.

## Findings

**F1 (blocking): the limit is checked on the path as spelled, not the path that gets written.**

`insideEdit` passes `relative(root, abs)`, where `abs` is what `inside()` returns: the `resolve()`d spelling, not the real path. `writeRefusal`'s `norm` only fixes slashes, a leading `./` and case. On NTFS, these all write the protected file while failing the match:
- `package.json.` and `package.json ` (Windows drops trailing dots and spaces);
- `package.json::$DATA` (the file's main stream);
- the short name `PACKAG~1.JSO`.

A named folder can be dodged the same ways: `src.\price.js`, `SRC~1\price.js`.

The rest of the workspace already handles these. `GIT_SEGMENT` (`workspace.js`) refuses `.git.`, `.git::$DATA` and `GIT~1`, and the person's permission rules use `canon()`, which resolves links and `..`.

The broad allow-list has a related gap. An `out/` or `.bunny/` that is a junction (or a hard-linked file inside it) lands the write somewhere else. `inside()` checks only that the real parent is inside the workspace, not where the limit allows. A junction made beforehand would do it, or one made by `run_command`, which is already a known gap.

**Fix:**
- Check the limit on the same canonical path the permission rules use: `workspace.canon(path)`, which resolves links and `..`.
- Normalise NTFS aliases per segment: drop a `:stream` suffix and trailing dots and spaces.
- While a rule is on, refuse any segment that looks like a short name (`~\d`).
- Refuse when `canon` returns `null` or `false`.
- Add tests for each of: trailing dot, `::$DATA`, the 8.3 name, a junctioned `out/`, and a junctioned `.bunny/`.

**F2 (blocking): "typed" includes messages the person didn't type in the window.**

`typedNow` (`app.js:2937`) keeps every `role: 'user'` message with `kind === 'text'`. `sessions.append` defaults every message's kind to `'text'` (`sessions.js:227`), so the filter keeps all user-role messages: those from a schedule (`origin: 'schedule'`) and from a paired device (`origin: 'device'`) as well as the window's own (`origin: 'person'`, `app.js:2748`). The current `content` is also pushed regardless of origin.

So a scheduled task's prompt or a phone message can **lift** a limit typed in Bunny's window ("you can edit the code now"). That runs against:
- RT4's rule (`app.js:2748`) and `workRecord.js:24`, which count only `origin === 'person'` as the person's rule;
- the 0.1.19 release notes, which say rules from a scheduled task or your phone don't count.

A rule added from another source only restricts, so that direction is fail-safe. Lifting is not.

**Fix:**
- Build `typed` from messages with `origin === 'person'` only.
- For the current message, include it only when this request is the window's own (not `body.scheduledTask`, `req.bunnyRemote` or `req.bunnyDevice`).
- At the least, let only an `origin === 'person'` message lift a rule.
- Add a test: a device or schedule "you can edit the code now" leaves the rule on.

## Notes (not blocking)

- **N1: `run_command`.** It isn't covered (known, and said in the help). A command still goes through the permission card. Make the chip say that commands can still change files, so the person doesn't read the rule as a sandbox. This matches "A guard rail, not a sandbox".
- **N2: the message quotes the person's words.** The refusal and the chip quote the person's words (`quote`, at most 100 characters, control characters removed) back to the model and the UI. That's the person's own text, so it's fine. The chip is sent as notice text, so make sure the UI renders it as text, not HTML.
- **N3: pasted text counts.** A pasted document that says "do not change …" adds a rule; one that says "you can edit the code now" lifts one. The person sent it, so it counts. Worth a line in the help.

## What holds

- **Only user-role text is read.** Tool results, file text, pages and assistant turns never reach `parseWriteRule`.
- **Every edit tool goes through `insideEdit`**, and `.git` is still refused first.
- **The refusal message tells the model not to look for a way around it.**

## Checks

- **Tests.** I ran `node --test test/folder-first-0120.test.js` at cde7a4af: 11/11 pass. None covers path aliases, links or message origin.

## Re-check at 277e2116, piece C on claude/piece-c-0120 (supersedes the FAIL at cde7a4af): FAIL on F3, a new finding; F1 and F2 are fixed

The owner's go is now on record: the v0.1.20 live-test delegation on main c9a46f86 (`docs/plans/2026-12-22-v0.1.20-plan.md`) covers typed limits, test 02.

**F1 is fixed.**
- `limitGate` (`harness/limits.js`) checks the real path from `workspace.canon(path)` for write_file, edit_file, multi_edit (one `path`), download_file and the three make_* tools.
- `writeRefusal` normalises every segment (drops `:stream`, trailing dots and spaces, lowercases). It refuses an 8.3 name (`~\d`) in either the real path or the spelling, and refuses a `canon` of null or false.
- `.bunny` counts only when the real path is `.bunny`.
- `insideEdit` stays as a second net, with the same segment normalisation.
- Tests cover the trailing dot, `::$DATA`, the 8.3 name, and a real junctioned `out/` and `.bunny/`.

**F2 is fixed.**
- `typed` is built from `origin === 'person'` (or legacy messages with no origin) only.
- The current message is added only when the request is the window's own (not `scheduledTask`, `bunnyRemote` or `bunnyDevice`).
- A test shows a scheduled "you can edit the code now" does not lift the limit.
- `typedLimits` can be written only by the server (`ctx.save`); no route passes a body to `sessions.update`.

**Commands and set_limits.**
- `commandRefusal` reads redirects, the PowerShell and cmd file verbs, and the forms that change files without naming them (git, package installs, `sed -i`, formatters, `-c`/`-e` programs). Under a broad limit or "no code" it refuses those.
- `no_commands` refuses every command.
- `set_limits` only tightens, and its `quote` must be in the person's own typed text.
- This is a guard rail, and the chip now says so: "Not covered: what a program it runs does inside." That answers N1.

**F3 (blocking): after a rewind or an edit, a new limit can be missed.**

`limitFor` keeps `processed` as a *count* of the person's typed messages, and reads only `typed.slice(processed)`. A rewind (`sessions.js:353`) or an edit (`:409`) shortens or rewrites that list:
- **Rewind.** With 5 typed messages processed and a rewind to 2, the next typed messages (3, 4, 5) are not read, because `typed.length <= processed`. A "do not change src" typed then is silently not a limit. Message 6 is read only from index 5 on.
- **Edit.** Editing an earlier message into "do not touch package.json" keeps the count the same, so the edited text is never read.

The other direction is safe, because a lift is missed the same way and the limit stays. But a limit the person types is the thing this control promises to keep. No chip appears when it's missed, but the person has no other sign.

**Fix:** track processed messages by message `id`, not by count. Pass `{ id, content }` in `typed`, save the last processed id, or a list of processed ids, and read every person message not yet seen. On a rewind or edit that removes or changes a processed message, re-fold from `null` over the remaining typed messages, plus any `set_limits` result still backed by a typed quote. Add tests: a limit typed after a rewind applies, and an edit that adds a limit applies.

**Notes (not blocking):**
- **N2.** The chip is sent as notice text. Before the merge, check that the UI renders it with `textContent`.
- **N3.** That pasted text counts, both ways, is not in the help yet.
- **N4.** Between the gate's `canon` check and the write (a permission card can wait for minutes), a process started earlier (`start_process`) could turn `out/` into a junction. `insideEdit`'s second net checks the spelling, not the real path. Consider calling `canon` again inside `insideEdit` while a limit is on.
- **N5.** `writeFiles` (the saved page copy) goes through `insideEdit` only, not `limitGate`. It's not a model tool, so this is fine, but N4's fix would cover it too.

**Tests.** I ran `node --test test/piece-c-0120.test.js test/folder-first-0120.test.js` at 277e2116: 22/22 pass. None covers a rewind or an edit.

## Re-check at 0434a7d7 (supersedes 277e2116): PASS

Scope: 277e2116..0434a7d7 in `harness/limits.js`, `workspace.js`, `sessions.js` and `app.js` (`typedIds`), with P0 round 3 merged in.

- **F3: met.**
  - `limitFor` keys each person message by id and a sha1 of its text, and keeps the keys on the record (`typedLimits.seen`).
  - If every key read before is still present, only new messages are folded in.
  - If any key is gone (a rewind) or changed (an edit), every person message is read again. The kept rule survives only while its quote is still in a typed message.
  - The window's message, not yet on the record, is keyed `current:` and read again next time. A lift still needs a typed message with `origin === 'person'`.
- **N4 and N5: met.** `insideEdit` calls `canon(abs)` again at the moment of the write and passes both the real and the spelled path to `writeLimit`. A failure gives `false`, which is refused while a limit is on. This also covers `writeFiles`.
- **N2: met** (`textContent`). **N3** is still open (no help line about pasted text); this is not blocking.
- **N6 (non-blocking, fix before 0.1.21).** `sessions.js` keeps only the last 500 keys in `seen`. In a chat with more than 500 person messages, the oldest keys drop out, so `still` stays true but those messages count as "fresh" and are folded on top of the kept rule every reply. If one of them says "you can edit now", it lifts a later limit. Fix: keep the keys of the newest messages and treat everything before the oldest kept key as already read, or store the last-read position by id. Add a test with a lift before the cap and a limit after it.
- **Tests.** I ran `node --test test/piece-c-0120.test.js test/folder-first-0120.test.js` at 0434a7d7: 22/22 pass. They include the F2/F3 rewind and edit test.

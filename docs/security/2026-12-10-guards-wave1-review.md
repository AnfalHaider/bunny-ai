# Security review: guards step 2, wave 1 (W1, W2, W3, W5), 2026-12-10

**What was reviewed.** Builder A's four branches, each one commit cut from `main` 9e26ee8e, read against the spec (`docs/plans/2026-12-09-guards-spec.md`, 1a2816a7). W4 was reviewed separately (`2026-12-10-guards-w4-review.md`).

All tests ran with `BUNNY_FAKE_UPSTREAM=1` and `BUNNY_DATA_DIR` set to a new temp folder.

| Item | Branch @ sha | Tests | Verdict |
|---|---|---|---|
| W1, the block list | `claude/v0117-w1-blocklist` @ adedcbc2 | auto-judge suites: 19 of 19 pass | PASS |
| W2, scheduled runs (S-H1) | `claude/v0117-w2-schedules` @ 54f24e4c | scheduled-never-waits, install-anywhere, install-npm, auto-judge: 58 of 58 pass | PASS |
| W3, Stop reaches background work (S1, server) | `claude/v0117-w3-stop` @ 4e44dd0e | stop-reaches-everything plus 28 suites that touch helpers, terminals or chat delete: 288 of 296 pass. The 8 failures are `office-make` and `documents`, which fail the same way on `main` 9e26ee8e in my worktree because the `docx` package isn't installed there. They're unrelated to W3. | PASS |
| W5, the Remove rows | `claude/v0117-w5-remove` @ e8c40e91 | folder-trust, local-*, folder-rules: 183 pass, 0 fail, 1 not run | PASS |

## W1: the block list (adedcbc2)

- **What changed:** text only, in `JUDGE_SYSTEM`'s block line in `autoJudge.js`.
  - It names every item of the spec's list, with the Windows spellings.
  - The judge's inputs are unchanged: typed turns only, never tool results.
  - Unchanged too: a JSON-only answer, failing closed, and the limits of 3 blocks in a row or 20 per reply.
- **Not provable here:** whether a real model follows the list. This stays UNKNOWN until the owner's real-model run. The release notes should say so.

## W2: a scheduled run never waits (54f24e4c)

- **`askPermission`** answers no at once when `scheduledTask` is set. It records the summary, cut to 160 characters, and keeps at most 20.
  - The run's `lastResult` keeps 300 characters of the reply, plus one "Skipped: …" line per skip.
  - A run can no longer hang on a card.
- **Tools not offered to a scheduled run:** `create_tool`, `install_from_github`, `install_plugin`, `install_skill`, `add_connector`, `add_skill`, `schedule_task`, `request_capability`, the browser tools and the `computer_*` tools.
  - They are removed from the offered list.
  - They are also refused at `runTool`'s "not offered" check (`notForScheduled`), so a call to a deferred tool is refused too.
  - Two IA-8 tests now expect `denied` instead of the old fixed line. That's stricter, not looser: no install step ever starts.
- **One run per schedule:** `schedulesInFlight` keeps the ids, and the id is cleared in a `finally`. The `schedulePass` flag stops a second tick from starting a second pass.
  - The only caller of `runDueSchedules` is the exported interval, so returning `[]` while a pass is running has no other effect.
- **Left for P2:** `remember` is still offered to scheduled runs. The spec moves it with P2 (W2-5), so that's not a gap in W2.

## W3: Stop reaches everything a chat started (4e44dd0e)

- **Background helpers:** each one gets its own `AbortController`, kept in `helperAborts` under its child chat id with its parent's id.
  - The streaming call uses that signal, where it used to have `undefined`.
  - A stopped helper doesn't fall back to another model: the `ownAbort?.signal.aborted` check.
  - The entry is removed in `finish`.
- **`POST /api/sessions/:id/stop`** aborts that chat's reply and its background helper.
  - The route is not window-only, which is right.
  - It was already on the device allow-list (`remoteAccess.js:182`), and a Chats device can already delete a chat or send to it. So a device gains nothing new.
  - The route returns 404 for an unknown chat.
- **Deleting a chat** first stops the chat and every background helper below it. It follows `parentId` through the levels below it, then stops their programs (`stopChatProcesses`) and their terminals (`killOwned`).
  - A terminal's owner comes from `body.sessionId`, checked as a uuid.
  - Creating a terminal stays window-only, so a page can't set someone else's owner by itself.
- **Server close** now also stops terminals (`terminals.stopAll()`).
- **Not in W3, by the spec:** stopping a parent chat's reply doesn't stop its background helpers. Deleting the parent does, and "Stop all background work" is W2-9.

## W5: the Remove rows (e8c40e91)

- **B3, Smart no longer needs git:**
  - `smartMode` loses the git condition;
  - the `folderTrust.notGit` refusal is gone;
  - the trust card is offered in folders that aren't git;
  - the words drop "git" in the mode menu, the chip's tip, Settings and the card. The card also drops "This is a git folder, so changes can be undone."
  - What still holds Smart to Ask is unchanged: a device, no folder, the check off or unreachable, and a folder that isn't trusted. `folder-trust` writes stay window-only.
  - `GET /api/folder-trust` still returns `git`. It's information only, and nothing decides on it.
- **I2, the model-folder lock:**
  - `lockFolder`, `aclAllowed`, `ACL_CHECK_SCRIPT`, the `lock` option and `MSG.perms` are removed;
  - so is LF-22's removable-drive refusal and its message.
- **Still in place** (checked in the file at e8c40e91):
  - the drive-type check: network, unknown, CD and RAM drives are refused, at `localFolderRules.js:73-74`;
  - `isProtected`, plus the `$recycle.bin`, `.git` and system-folder refusals;
  - the link refusal on the `Bunny models` folder;
  - no overlap with Desktop, Downloads or project folders;
  - the LF-18 re-hash before a start;
  - LF-17 "delete only the recorded file";
  - the LF-24 removal.
- **Accepted by the owner's go:** in a trusted folder that isn't git, Rewind undoes file-tool edits but not what a command did.
  - The judge still blocks deleting files that already existed (W1).
  - Protected paths ask in every mode once W2-1 lands.

## Notes, not blocks

- **W5, pictures:** Builder says two help pictures, `permission-rules.png` and `folder-trust.png`, now differ and haven't been regenerated (O7). They need redrawing from an invented profile before the release.
- **W5, wording:** `localStore.js:3` still says the `Bunny models` folder is created "with an owner-only permission set". That's a comment only.
- **The gate:** none of the four has had a gate run yet. Each sign-off is for its sha; the integration sha still needs the gate and the real-window walk (W4).

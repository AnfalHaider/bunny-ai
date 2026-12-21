# Security review: engines-out-1 at 8f3cfec7

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder C.

**Scope.** Four commits on 38022af0 (b690d906, 2520b995, 86f76eaa, 8f3cfec7); 109 files, +1537 −9933.

**Rating: HIGH.** It deletes a whole feature, changes the device rules and adds a delete action. The owner's go is relayed by the Chief of Staff: remove both engines, and "0.1.19 should be the complete update, dont leave anything out." Tech Lead reviews in parallel.

**Verdict: PASS.**

## 1. No path can start an engine

- **The code is gone.** At 8f3cfec7 no file is left under `src/server/engines/`. `unpack.js` and `handover.js` moved to `src/server/`, and `unpack.js` is unchanged (a rename with 0 lines changed).
- **Nothing left reads or runs an engine.** A search of `src`, `electron` and `scripts` finds no `startClaude`, `startCodex`, `claude.exe`, `codex.exe`, `engines/claude…` or reader of the `engine`, `engines` or `useBunnyEngine` settings. The one exception is the start-up line that deletes those keys (`app.js:560`).
- **The one program start left** is Claude's own `auth logout` in the clean-up (section 2).

Every way an engine used to start:

| Path | What happens now |
|---|---|
| The engine choice | The chip, the switch and the engine settings are removed from the screens. `POST /api/sessions/:id/engine` is gone. |
| A chat that names an engine | `PATCH /api/sessions/:id` drops `engine` from the patch for everyone (`app.js:2449`). `sessions.update` keeps only `{ id: 'bunny', … }` and deletes anything else (`sessions.js:307-311`). Creating a chat takes no engine. |
| A saved chat on Claude Code or Codex | Moved at start (`moveEngineChats`, `app.js:558`). Any left over is moved when sent to (`app.js:4590`). It continues on Bunny's engine with the hand-over owed and the plain line. Nothing is started. |
| Scheduled tasks | They post to the same messages route, so they get the same move to Bunny. No engine path. |
| Phone or browser access | `deviceRefusal` refuses every non-GET under `/api/engines`. The window-only list keeps `/api/engines(/.*)` for writes. There are no engine routes left to start anything. |
| Plugin installs and Bunny local | They moved with `unpack.js`, and `killTree`/`minimalEnv` moved to `process.js`. The tests for unpack (new) and install-anywhere pass. |

## 2. The clean-up can't be steered outside `<data>/engines`

- **No path comes from the request.**
  - `POST /api/engines/cleanup` is window-only (`windowOnly(req, res)`) and refused to devices at any level.
  - It needs `confirm: true`.
  - It reads only `anyway`. `cleanUp` gets only `dataDir` and `anyway`, and removes exactly `join(dataDir, 'engines')`.
- **Links and junctions.** `removeTree` (`toolInstall.js:27`) checks each entry with `lstat` before recursing. A link is removed on its own (`rm` without recursion, then `unlink`, then `rmdir`), never followed. On Windows, Node reports a directory junction as a link to `lstat`.
  - A junction or link inside `engines` is removed, and its target is kept.
  - If `engines` itself is a junction, only the junction is removed.
  - `sizeOf` (for the list) doesn't follow links either: a link entry isn't a directory to `readdir`.
- **A failed sign-out.** It returns 409 `engine.signoutFailed` and deletes nothing, unless `anyway: true` is sent (the second button).
- **The sign-out program** is `<data>/engines/claude-code/<version>/claude.exe`.
  - `version` comes from `current.json` and must match `^[\w.-]+$`. A single segment like `..` can only reach `<data>/engines/claude.exe`, which is still inside `engines`.
  - It runs only if its sha256 still matches the hash recorded when it was downloaded.
  - It gets the small environment and the account folder as its home, `auth logout` only, at most 20 seconds, with its process tree killed on timeout.

## 3. May a device read the leftovers list? Yes

`GET /api/engines` returns:
- the program names (Claude Code, Codex);
- their sizes;
- whether a sign-in folder exists;
- the total.

There are no paths, accounts, tokens or file contents. A phone can say "delete these from Bunny on the PC", but it can't delete them.

## Checks

- **Tests.** I ran `node --test` on these files at 8f3cfec7: 103/103 pass.
  - engine-leftovers
  - handover
  - unpack
  - install-anywhere
  - project-context
  - device-access
  - remote-access
  - window-only-get
  - electron-parses
- **Not run.** I didn't run e2e or the gate.
- **Links and junctions were checked by reading the code, not by running it.** The Security role can't write a scratch script (the role hook allows only docs).

## Notes (not blocking)

- **N1:** add a unit test to `test/engine-leftovers.test.js` that runs the clean-up on an invented data folder in two cases, with a stubbed sign-out:
  - `engines/codex/link-dir` is a junction to a folder outside `engines` that holds a file;
  - `engines` itself is a junction to an outside folder.

  The outside file must survive both. This pins down the claim in section 2, which today rests on reading the code. Worth adding in this piece.
- **N2:** `claudeSignOut` runs the program without a hash check when `current.json` has no `sha256`. Return `'failed'` when the hash is missing; the person can still press "delete anyway". Only a program that can already write to the profile could take advantage of this, so it's LOW.

## Re-check at 04353e11 (supersedes 8f3cfec7): PASS

`git diff --stat 8f3cfec7 04353e11` lists four files, 1 line added and 8 removed:
- three README lines about Claude Code's sign-in address are removed;
- the dead sign-in dialog CSS is removed from `app.css` and the bindings file;
- one comment in `engine-leftovers.js` now names Design's drawing d21b73e5.

No logic changed. Everything in sections 1–3 holds. N1 and N2 are still open.

## Re-check at 48379b3f, final (supersedes 04353e11): PASS

**e18e0dc0 (Tech Lead's review):**
- **The move.** `moveEngineChat` is now called before the person's message is added (in the messages route). It's the same function, and it writes only Bunny's own `{ id: 'bunny', from, handoverPending }` record and the plain line. It starts nothing.
- **Settings PUT** discards `engine`, `engines` and `useBunnyEngine` from the body, so they are never saved.
- **The summary row** carries `engineId`, so the start-up move skips chats that aren't on an engine. A chat whose row lacks it is still moved when it's next sent to.
- **`leftovers()`** adds `small` (only small files: no program and no sign-in). The page then offers to delete small files, with no sign-out wording.
- **Dead CSS** is removed.

**48379b3f (my notes):**
- **N1 is done.** In `test/engine-leftovers.test.js:147`, real junctions are made both inside `engines` and as `engines` itself. The clean-up removes the junction, and the outside file survives.
- **N2 is done.** `claudeSignOut` returns `'failed'` unless `current.json` has a `sha256` string that matches the program. A test shows the program isn't run, the clean-up is blocked, and "Delete anyway" deletes.

**Tests.** I ran `node --test test/engine-leftovers.test.js test/handover.test.js test/device-access.test.js test/window-only-get.test.js test/electron-parses.test.js` at 48379b3f: 28/28 pass.

The rating stays HIGH. No notes are open.

# Security review: leftovers-0119 at fb292494

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder D. Base: 38022af0, one commit.

**Rating: MEDIUM.** It tightens the Attach file check and is otherwise small fixes.

**Verdict: PASS.**

## Items

- **Attach: the file can't be swapped while it's opened. This closes my lt-c LOW.** `electron/attach-files.js` now:
  - reads `lstat` and `handle.stat()` with `{ bigint: true }`, so Windows' 64-bit file ids keep their full precision;
  - skips the file unless `dev` and `ino` are the same before and after `open`, with the message "changed while it was being opened".

  A file swapped for a link between the check and the open now fails: the link's own id differs from its target's. The size checks are unchanged.
- **Key rest kept apart from credit rests. This closes LT-2 N3.**
  - `keyRests` is now a `Map` holding its own end time.
  - `cool(…, 'key')` writes only there.
  - `coolingUntil` reads it, and forgets it once it has ended.
  - `clearKeyRest` deletes only the key rest. A credit or usage-limit rest is never cleared by a new key.
- **Click refusal wording.** "No page has been read in this reply yet" is text only. The check is unchanged.
- **Known-folders cache. This closes the 0.1.17 note.** When a folder is picked or changed, `knownFolders({ fresh: true })` is asked again rather than using the 10-minute cache, so a moved Desktop or Downloads folder is seen when a folder rule is decided.
- **Auto note shows the model's display name.** It comes from the page's own model list and is still set through `textContent` (`chat.js:1653-1655`).
- **e2e `connector-signin` writes its screenshots to a temp folder.** Test only.

## Checks

- I ran `node --test test/attach-files.test.js test/leftovers-0119.test.js test/screen-safety.test.js` at fb292494: 53/53 pass. These were the only files, because a gate may be running.
- I didn't run e2e.

## Still open

- **E13: `--fork-session`.** It needs the pinned CLI checked, and it isn't in this piece.

## Re-check at 82a4b648 (supersedes fb292494): PASS

- **82a4b648 (Tech Lead).** `checkFolder` takes `freshKnown` (default false). Only `setDownloadFolder` (`localStore.js:69`) passes `true`. The check made on each use (`localStore.js:61`) uses the 10-minute answer again.
- **Every pick still gets a fresh lookup.** Known folders are used only for the download folder (`localFolderRules.js:115-117`), and the only place it is chosen asks Windows fresh. A Desktop or Downloads folder moved within 10 minutes is still seen when it matters.
- **The check on each use** is the one that was there before 0.1.18. It can be up to 10 minutes stale, only for a folder that was already accepted at the moment it was picked.
- **Tests.** I ran `node --test test/leftovers-0119.test.js test/attach-files.test.js` at 82a4b648: 8/8 pass.

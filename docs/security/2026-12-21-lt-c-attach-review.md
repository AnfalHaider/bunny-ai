# Security review: lt-c Attach through IPC (07d6bb22)

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff.

**Rating: MEDIUM.** It adds a new window-to-main channel that reads files.

**Verdict: PASS.**

## Scope

- Commit 07d6bb22 only, on 93d2c1ba. The files are:
  - `electron/attach-files.js` (new);
  - `electron/main.js` (the `dialog:pickFiles` handler);
  - `electron/preload.cjs` (`pickFiles`);
  - `electron/start-folder.js` (adds `attach`);
  - `src/ui/chat.js` (the Attach button);
  - `test/attach-files.test.js`.
- I ran `node --test test/attach-files.test.js` at 07d6bb22: 3/3 pass. I didn't run Electron.
- The rest of lt-c is Tech Lead's.

## The sender check

`allowedSender` is `isOwn(event.senderFrame?.url)`. That is the same check, against Bunny's own page origin, that the other window-only handlers in `main.js` use (theme, folder rules, local models, open in browser).

So the browser panel's pages and any other origin get "Not allowed", and no chooser opens.

## Can the page steer the path or read files it didn't choose? No

- **The page sends only a chat id.** The preload passes a string or null. The handler uses it only when it matches `^[a-f0-9-]{36}$`.
- **The starting folder is looked up in the main process.** It comes from `adminFetch('/api/sessions/<id>')` as `session.folder`, never from the page.

  The worst a page can do is start the chooser in another of the person's own chats' folders. The person still picks the files.
- **The only paths read are those from `dialog.showOpenDialog`**, the person's own choice in the native chooser. No path goes back to the page: it gets only the name, the MIME type (from a fixed extension table) and the bytes.
- **Links and non-files are skipped by name.** `lstat` is used, not `stat`, and anything that isn't a plain file is listed as "not a plain file", so a symlink is never followed. (A Windows `.lnk` shortcut is a plain file, so its own bytes are read, not its target's.)

## Size limits

- **At most 8 files.** Any more are dropped (`slice(0, 8)`).
- **At most 30 MB each.** It's checked with `lstat` before reading, and a larger file is skipped with a message. So at most 240 MB travel over IPC in one pick.
- **The bytes then go through the page's existing `addFiles`,** the same path as the old `<input type=file>`. So the chat's own attachment limits still apply.

## Notes (not blocking)

- **N1 (LOW):** a page can call `pickFiles` repeatedly and open chooser after chooser. That's a nuisance, not a leak, since every file still needs the person's pick. A busy flag, allowing one chooser at a time per window, would stop it.
- **N2 (outside this commit):** the existing `dialog:pickFolder` handler doesn't check the sender. It only returns a folder the person picked, but for consistency it should get the same `isOwn` check. That's a follow-up.

## Re-check at 54ac3b99, the final tip of lt-c (supersedes 07d6bb22): PASS

The commits since 07d6bb22 are c23e93e9 and 36bc7848 (Tech Lead's E4 status line and its colour, `textContent`), and these four:

- **c3d1b322 and faabd1a8 (Tech Lead's LOW (1)).**
  - The file is opened once.
  - Then `handle.stat()` checks that it is a plain file of at most 30 MB.
  - Then it is read from that same handle in chunks of up to 1 MB, never more than 30 MB + 1 bytes. A file that grows past the limit after the check is refused.
  - The handle is closed in a `finally`.

  The size race is closed.
- **fe164b34 (my N1 and N2).** `electron/chooser-gate.js` wraps both `dialog:pickFiles` and `dialog:pickFolder`:
  - a sender that isn't Bunny's own page gets "Not allowed", so pickFolder now has the own-page check;
  - a second request while a chooser is open in that window is refused (Attach says so; the folder chooser answers as a cancel);
  - the open flag is cleared in a `finally`.
- **54ac3b99 (Tech Lead's LOW (2)).** If the chooser doesn't answer, the page shows "The file chooser didn't open; try again." It no longer clicks the page's own input after an await.

Tests: I ran `node --test test/attach-files.test.js test/chooser-gate.test.js` at 54ac3b99: 7/7 pass.

**Remaining (LOW, not blocking).** `lstat` still runs before `open`. So a file swapped for a link between the two is opened through the link, and `handle.stat()` sees the link's target, a plain file. Exploiting this needs a local program that can write to the folder the person chose and has the right to make symlinks.

To close it: compare `dev` and `ino` from `lstat` with `handle.stat()`, and skip the file if they differ. That's a v0.1.18 item.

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

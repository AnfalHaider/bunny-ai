# Security review: real-window-fixes at 4c2ff234

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder E.

**Scope.** Two commits on ff327cdf (35655aca, 4c2ff234); 7 files, +124 −24.

**Rating: MEDIUM.** It changes the IPC handlers for Attach and Save as.

**Verdict: PASS.**

## The fix

`electron/attach-files.js` and `electron/made-file.js` now pass `event.sender` to `windowOf`, where they passed `event`. `windowOf` (`main.js:120`) is `BrowserWindow.fromWebContents(sender)`, accepted only when that window's own `webContents` is the sender. With `event`, it found no window, so both dialogs failed in the real app. Only the documented type changed: `(sender) => …`.

## The sender checks still refuse anything but Bunny's own window

| Handler | Check |
|---|---|
| Attach (`attach-files.js:17`, `:28`) | `allowedSender(event)` runs first, wired in `main.js:326` as `isOwn(event.senderFrame?.url)`. `dialog:pickFiles` also goes through the chooser gate (own window, one chooser per window). |
| Save as and the other made-file actions (`made-file.js`, `guarded`) | `allowedSender(event)` runs first, wired in `main.js:228` as `isOwn(event.senderFrame?.url)`. Then both ids must be UUIDs, and the main process finds the file under `<data>/made/<chat>/` itself. |

The `windowOf` change only picks which window owns the dialog. It runs after the sender check and widens nothing. The tests cover the refusal (`attach-files.test.js:62`, `made-file.test.js`) and use a strict `windowOf` fake that accepts only a WebContents.

## The dialog stubs can't ship

- **How they're set.** `e2e/real-window-dialogs.mjs` replaces `dialog.showOpenDialog` and `showSaveDialog` at test time, through Playwright's `app.evaluate` in the launched main process. Nothing in `electron/` or `src/` reads an environment switch for them.
- **The test runs on invented data:** a temp `BUNNY_DATA_DIR`, `BUNNY_FAKE_UPSTREAM=1` and a temp `--user-data-dir`.
- **The installer can't include them.** Its `build.files` lists only `electron/**`, `src/**`, `package.json` and the two icons, so `e2e/` and `test/support/electron-fakes.mjs` are left out.
- **The gate step** runs the script unless the gate is in quick mode.

## Checks

- **Tests.** I ran `node --test test/attach-files.test.js test/made-file.test.js test/chooser-gate.test.js test/electron-parses.test.js` at 4c2ff234: 13/13 pass.
- **Not run.** I didn't run the e2e script, because it launches Electron.

## Re-check at 876bae10 (supersedes 4c2ff234): PASS

- **What changed in `app.js`.** When the stand-in local models have no `placesView`, `GET /api/local-models/places` now answers `200 { available: false }` instead of 404. Every other method and sub-path still answers 404. `local-places.js` treats a view with no `download` as no view.
- **Nothing new leaks.** The answer is a constant: no paths, no names. `windowOnly(req, res)` still runs first, so a device is refused exactly as before; the LF-13 test covers both levels. The real Bunny local still serves its view as before.
- **The rest is walk-script and e2e changes.**
- **Tests.** I ran `node --test test/local-places-routes.test.js test/attach-files.test.js test/made-file.test.js` at 876bae10: 15/15 pass.

## Re-check at 618536bd (supersedes 876bae10): PASS

Only `e2e/q2-s1-walk.mjs` changed (+5 -1): a mid-line comment had switched off the B9 no-403 check, and now it runs. No app code changed since 876bae10.

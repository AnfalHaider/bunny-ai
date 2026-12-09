# Security review: guards step 2, W4 (one window-only list), at cdec3061 (2026-12-10)

**What was reviewed.** Builder C's branch `claude/v0117-w4-windowonly`, one commit, cdec3061, cut from `main` 9e26ee8e. It was checked against the spec's W4 (`docs/plans/2026-12-09-guards-spec.md`, 1a2816a7).

## What I checked

- **The list moved without a change.** I diffed the lists and the matcher in 9e26ee8e's `src/server/windowOnly.js` against cdec3061's `src/shared/windowOnly.js`, from `/** Settings keys` to the end, and they are identical. The old copy in `src/ui/api.js` differed only in one comment. No route, method, setting key or session setting was added or dropped.
- **Every consumer uses the same file:**
  - the server, through `src/server/windowOnly.js`, which now only re-exports the shared file, so `app.js:22` and `remoteAccess.js:172` are unchanged;
  - Electron's `secure:write`, through `electron/main.js:11`, which imports `../src/shared/windowOnly.js`;
  - the pages, through `src/ui/api.js:5`, which imports `../shared/windowOnly.js` and re-exports the names.

  `git grep` finds no other list.
- **Serving the file.**
  - `app.js:4889-4892` serves exactly `/src/shared/windowOnly.js`, with `no-store`. Nothing else under `/src/shared/` is served, and every other path outside `/src/ui/` stays 404. Builder's static-serving test covers `..` and `/src/server/*`.
  - The file holds no secret: the same list already shipped in `api.js`.
  - It is served without the token, as every page file is.
- **Devices still load pages.** A Chats device may GET any non-API path (`remotePolicy`, `remoteAccess.js:194`), so a phone page can load the shared module. An Everything device goes through `route()`. Device refusals are unchanged, because they use the same `isWindowOnlyRoute`.
- **The gate walk** (`e2e/w4-window-walk.mjs`) runs in an invented profile (a temp `BUNNY_DATA_DIR` and user-data folder, `BUNNY_FAKE_UPSTREAM=1`) with the guard on. Its control G0 proves the guard refuses a plain-HTTP hooks write. It is wired into `scripts/gate.mjs`.
  - Builder states its limit: it walks pages and the window-only reads, not every write control. Write drift is now removed at the source, because there is one list.

## Tests

| Run | Where | Result |
|---|---|---|
| The window-only, browser-mode, remote-access, engine-switch, folder-rules, quick-ask, local-places, project-context, engine-device and request-guard suites | cdec3061, with `BUNNY_DATA_DIR` set to an invented temp folder and `BUNNY_FAKE_UPSTREAM=1` | 265 tests, 265 pass, 0 fail |
| The real-window walk | Not run by me (my worktree has no Electron binary) | Builder reports 27 of 27 clean. The gate runs it. |

## Notes, not blocks

- The phone web app's service worker and offline page: QA should open a phone page once after the update. It now imports a second path (`/src/shared/windowOnly.js`), which an old cached `api.js` wouldn't ask for. That is a function check, not a security one.
- `src/server/windowOnly.js` stays as a re-export. It can be removed later, once every import names the shared path.

## Verdict at cdec3061: PASS

This is a move with no change to what is window-only, and the second copy is gone.

# Builder D - session log

Newest entry on top. Only this session (Builder D) writes this file.

## 2026-12-21 / 22 - lt-d (E5, E6, E8 to E11) and the live-test integration line

**Tasks from the Chief of Staff:** the six small fixes from the live-test audit (`claude/lt-d`), a diagnosis of the no-network test, then to be the integrator for the live-test batch (`claude/lt-integration`).

**lt-d, `claude/lt-d` @ 70d8e906 (Security signed; one fix round on E10)**
- **E5** web search: a page with no result markers that is not the provider's own "no results" page says "<engine>'s search page could not be read (layout changed?)" and the next engine is tried. "No results." only when every engine's own no-results page says so.
- **E6** `read_url`: the result starts with `Address: <final address>` when the page ended elsewhere, and a `Note:` for a sign-in, consent or almost empty HTML page.
- **E8** a local connector that failed to start is retried once per chat after a 30 s backoff.
- **E9** a missing program says what to install ("Node.js is needed to start X: install it from nodejs.org, then press Test."; also uv, Python, Docker Desktop) before the connector starts.
- **E10** a hook that held a message up (2 s or more) or failed shows as a step of the reply. First version showed the hook's error text and command start; Security found that could carry a token into the saved chat. Fixed: the hook's name only (or "Hook <n>"), a fixed failure sentence, nothing saved in an incognito chat, and a test with a token in the command and in stderr.
- **E11** updater: a GitHub 403 with no checks left or a 429 says "GitHub is limiting update checks, try later (resets at ...)"; the installer writes a marker first and the next start says whether the install worked; the marker's version is type-checked and capped.
- **no-network test** (`claude/lt-d-net` @ 34fa4bdc): the failures were not the network or a leak. A plain `node --test` does not load the guard preload that the runner loads, so real sites resolve. The file now says so first, in words.

**Integration, `claude/lt-integration`, candidate 2f6af409 (off 9ecc2561)**
- Merged, no squash and no force-push, one merge commit each: lt3-followups-on-sk1 @ cfe06600, lt-e @ 8eac526a, lt-d @ 70d8e906, lt-d-net @ 34fa4bdc, lt-c @ 54ac3b99, lt1-remotetrigger @ 564adf4e and then @ 802c2bbc, lt2-on-e4 @ c7147231, lt2-sec-followups @ 4ff8fa23; fast-forwards for Builder B's browser-kind test fix (1ec204cf) and the chip fix (2f6af409).
- **Conflicts:** (1) `src/server/app.js` createApp options line, lt3 and lt-e each added options: kept the union. (2) `src/server/app.js` runDuePass, lt2-on-e4 against the older E4 block: kept lt2-on-e4's lines. (3) `src/ui/automation.html` schedule row: kept the status-on-its-own-line version. `claude-code.js` and `events.js` merged without conflict (LT-2's INIT_NEXT_STEP and E13's reader and retry both survive).
- **Two fix commits:** 7c96eaa6, an extra `)` in three `ipcMain.handle` lines of Builder C's `electron/main.js` made the file fail to parse (it already failed on lt-c itself); 7a565334, LT-2 wrote a css rule straight into the generated `app.css`, so the rule moved into `docs/design/bunny-app-bindings.css`.
- **Gate:** `node scripts/gate.mjs` at 2f6af409, GATE PASSED 13/13, exit 0 (unit tests, e2e 718 passed 0 failed 3 skipped, window-only walk 27/27, audits 0 vulnerabilities, secret scan 1112 files).

**Found and handed on:** four `browser-kind` unit tests failed on Builder B's branch alone (LT-3's "look first" rule refused clicks the tests made without reading); Builder B fixed the tests. A test rewrites two tracked pictures (`docs/design/review-w36/built/connectors-needs-sign-in-phone.png` and `connectors-signed-in-desktop.png`) on every e2e run: I restored them; the Chief of Staff logged it for v0.1.18.

**Not done or not checked:** the 13 skipped unit tests and 3 skipped e2e tests were not looked into. A builder does not sign a release.

**Lesson (candidate):** a test that rewrites a tracked file leaves the worktree dirty after a clean gate, so "git status clean" stops being a reliable gate for the next run. A test should write its output outside the tracked tree (or compare, not overwrite), and the person who runs a gate should check `git status` afterwards and restore what a test touched, never commit it.

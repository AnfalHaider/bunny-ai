# Builder sign-off: release-lt-fixes at 2f6af409

Role: Builder (integrator for this batch: Builder D). Piece: `release-lt-fixes`. Candidate: `claude/lt-integration` @ `2f6af409`. Date: 2026-12-21 to 2026-12-22.
Verdict: the integration line builds and passes the gate. This is the integrator's account of what was merged and changed, for the reviewers; it is not a security or QA verdict.

## What was merged (base 9ecc2561), in order, one merge commit each, no squash, no force-push

| # | Merge commit | Branch @ sha | Who signed it before |
|---|---|---|---|
| 1 | ce00a88f | claude/lt3-followups-on-sk1 @ cfe06600 (Builder B: S-K1, LT-3, follow-ups) | Security |
| 2 | a62fae05 | claude/lt-e @ 8eac526a (Builder E: E7 adapter row at phone width) | Security, Design |
| 3 | 37a6c4e7 | claude/lt-d @ 70d8e906 (Builder D: E5, E6, E8, E9, E10, E11) | Security |
| 4 | 50c0cac9 | claude/lt-d-net @ 34fa4bdc (Builder D: no-network test says when the guard is not loaded) | (test note only) |
| 5 | d64ff24a | claude/lt-c @ 54ac3b99 (Builder C: Attach follow-ups) | Tech Lead, Security |
| 6 | 12acea20 | claude/lt1-remotetrigger @ 564adf4e (LT-1 and the E13 Stop fix) | Security (aed963fe) |
| 7 | 45f6b177 | claude/lt2-on-e4 @ c7147231 (LT-2; first commit fa44149c duplicates Builder C's 37b20b03) | Security (aaf07789) |
| 8 | 3870a95c | claude/lt1-remotetrigger @ 802c2bbc (N1 and N2 on top of 564adf4e) | Security (cceeb830) |
| 9 | (fast-forward) 1ec204cf | Builder B: test/browser-kind.test.js reads the page before clicking | (test only) |
| 10 | 66c8d9f2 | claude/lt2-sec-followups @ 4ff8fa23 (Builder A's last fixes) | Security (fdc07c3a) |
| 11 | (fast-forward) 2f6af409 | claude/lt-chip-engine @ 2f6af409 (0463851c + an unconditional renderPicker in openSession) | Tech Lead reviewing the line |

## Conflicts and how each was resolved

1. **Merge 2 (lt-e), `src/server/app.js`, the long `createApp({ ... })` options line.** lt3 had added `computer` and `readScreen` (with a comment); lt-e added `lanInterfaces` and `lanDefaultAlias`. Resolved as the union: each option once, lt-e's two before `networkProfile`, lt3's two after it, and lt3's comment kept. No other lines conflicted.
2. **Merge 7 (lt2-on-e4), `src/server/app.js`, `runDuePass`.** The integration side had an `if (failed) { ... }` block (E4) that uses a `failed` variable; lt2's version has `m.kind !== 'error'` on the text line and handles the failure through `failedEvent` just below. Resolved as lt2-on-e4's version of those lines, as agreed: the old block is dropped, and no reference to `failed` is left (checked).
3. **Merge 7 (lt2-on-e4), `src/ui/automation.html`, `renderSchedules` row.** The integration side has the status on its own line (a `status` const that covers a paused task and a failed last run); lt2 has the older inline text. Kept the integration side, because it already covers both cases. e2e `automation`, `schedule-status` pass.
4. No conflicts in `src/server/engines/claude-code.js` or `events.js`: LT-2's `INIT_NEXT_STEP` sentence and E13's reader and retry changes both survive, and `events.js` keeps `case 'notice'` (checked after merges 7 and 8).

## The two fix commits (these change signed code: reviewers should read them)

- **7c96eaa6, `electron/main.js`.** Builder C's branch (54ac3b99) itself fails `node --check`. Three handlers (`local:choose-download-folder`, `local:add-model-folder`, `local:pick-model-file`) had one `)` too many, which closed `placeCall` early and passed the chooser name to `ipcMain.handle`. Fixed by moving the paren so the chooser name is `placeCall`'s sixth argument, as its signature says. Three lines, one character each. (A guard test, `test/electron-parses.test.js`, now runs `node --check` over every electron and src file.)
- **7a565334, `docs/design/bunny-app-bindings.css`.** LT-2 wrote the rule `.tr-status.tr-note { color: var(--warn-text); }` straight into the generated `src/ui/app.css`, so `app.css` did not match its build. The same rule, unchanged, is now in the bindings file right after `.tr-status`; `app.css` is byte-identical and the check passes.

## Evidence

- `node --check` passes for electron/main.js, src/server/app.js, claude-code.js; electron-parses and css-check tests pass 7 of 7.
- Unit tests at 7a565334: phase 1 tests 2304, pass 2287, fail 0, skipped 13; phase 2 (guard and kit) 232 of 232.
- The 12 named e2e specs at 7a565334: 74 passed. After the fast-forward to 2f6af409: lt2-engine-chip, model-chip, engine-chip 20 of 20.
- **Gate at 2f6af409: GATE PASSED, 13/13, exit 0** (unit tests, end-to-end 718 passed 0 failed 0 flaky 3 skipped, window-only walk 27/27, memory check, dependency audits with 0 vulnerabilities, secret scan over 1112 files, git hooks). The three owner exceptions for GHSA-fc5q-39xc-vjpf and GHSA-g3hv-75wg-m249 expired on 2026-12-17 and are not counted; the audit passes without them. Full output: `docs/releases/gate-2f6af409.txt` (to be placed by the Chief of Staff).

## Not checked

- The 13 skipped phase-1 unit tests and the 3 skipped e2e tests were not looked into.
- Tech Lead's review of the openSession line (2f6af409) was still open when this was written.

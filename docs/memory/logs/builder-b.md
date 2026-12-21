# Builder B - session log

Newest entry on top. Only this session writes this file.

## 2026-12-21 - RT3 credit fallback (402 on a hand-picked model)

**Task:** run 3: a hand-picked OpenRouter model answered 402 and the NVIDIA (free) models were never tried. Branch `claude/rt3-credit-fallback` (db285c96, then f86849bb).

**What I built:** `src/ui/credit-fallback.js` (after a credits failure the next models come from other providers first, one per provider, then a cheaper model of the same provider; room for two more attempts, never past six); the page fetches the model list once more when no other provider is in it; the server retries once with a quarter of the max_tokens (not under 512) when the 402 says "lower max_tokens" with no number (`smallerTokens`); a diagnostic line on a credits failure (provider and counts only). Tests: `test/rt3-credit-fallback.test.js` (8); `e2e/lt2-credits.spec.js` now expects the one smaller retry.

**Open:** the root cause of "the first send asked only one model" is NOT proven; the code gives no single cause and I could not reproduce it. Tech Lead's PASS was b8209a9c at db285c96; f86849bb (the log line and the e2e count) needs a re-sign.

**Lesson:** I edited files while a gate was running, so its result proved nothing and 18 minutes were lost; and a new retry changed a hit count that an end-to-end test asserts (the gate found it, the unit tests could not). Never touch the tree during a gate, and before adding a retry or fallback search `e2e/` for assertions on how many times a model is asked.

## 2026-12-21 - LT-3 (screen safety), S-K1 (computer_key injection) and their follow-ups

**Task:** the owner's "Fix these first" after the Instagram run on v0.1.17 (a blind click at 0,1 before any screenshot, then a reCAPTCHA page), widened by the owner's
"check all other similar issues first", then Security's follow-ups, then S-K1 (HIGH, already in released builds), then a test fix on the integration line.

**What I built, and where it went (all with tests; no Electron, e2e or live site run by me)**
- LT-3, 5a007fd9 then e2cc1488, e31d9cf6, c41f08a9, 5358acdf, f82d6888, 8838dc43 (Security passed, HIGH, 3e3e4623): `src/server/screenSafety.js`, wired in `app.js`.
  Look first (per run, again after a click, key or scroll; the 2 px corner and points off the captured screen refused); CAPTCHA, sign-in and age walls refuse
  click and type in the panel and on the screen; the screenshot scale is per run; cards and the Auto check see what is clicked; password, card and code fields are
  never typed into (page script and server); Post/Send/Like/Follow/Buy/Pay/Delete-type labels (English and Urdu) ask in every mode; stale or unknown browser numbers
  refused (`chat.js` now passes the reply number to the tool); `screens/` pictures go with their chat and after 30 days; computer_use and banner rules for the model.
- Follow-ups F1 to F5, 99e474b5, b0fc9924, ec7dc8ef, d6eafee7, 234e66a1 (Security passed, c795476d); then, with S-K1 underneath, a3d167a1 (re-signed, f6b7dd6c),
  f4eb0e9a (no click yet: Enter judged like after a Tab) and cfe06600 (the Windows key refused in words). A `createApp({ computer, readScreen })` test seam was added for F5.
- S-K1, 8f9c90d5 (Security passed, HIGH, d170fe4e): `computer_key` takes only allow-listed key names, refused before PowerShell runs; keys, typed text, paths and
  sizes reach PowerShell through environment variables, never the script text; `createComputerStore({ run })` is a test seam.
- On the integration line: 1ec204cf, the four `test/browser-kind.test.js` tests now read the page one step before clicking (the stale-number rule is intended).

**Open items**
- UNKNOWN until a live run: how Instagram, Facebook, TikTok, X, Threads, YouTube and Google behave under the new refusals; the page script's hint, near-text and
  editor detection is tested on a fake page only; the Urdu button words are from my own knowledge, not a native list (Security or the owner should check them).
- Over-asking is expected: "Accept all", "Message", "Remove", "Submit" and "Report" buttons now always ask.
- Left alone on the Chief's word: screenshots going to a cloud vision model, and the panel's persistent cookies (notes for the owner).
- A new `("tab","tab")` refusal and a 6-key cap change what a model may send; the chat-delete route removing screens is covered by module and wiring tests only.

**Lesson:** three full unit suites at once on one PC gave a file-level flake in `test/history.test.js` (no assertion, "test failed"; it passed alone 3 of 3 and passed in
the second full run). Before changing code for a failure with no assertion, run that file alone, and run one full suite at a time. Also: a new rule that refuses
by sequence (the stale-number check) breaks every older test that clicks without reading first; search the tests for the tools it touches before pushing it.

## 2026-11-17 - v0.1.8 second build lane: final entry (retired by the Chief of Staff)

**Task:** second build lane for v0.1.8 under the Chief of Staff: the W6 line, then the queue the Chief set.

**What I built, and where it went**
- On the released line `claude/builder-b-w6-loop` (head bb5de9d, gate 8/8): the W6-x line, W4-8 (quick-ask key and busy message), W4-10 (plugin install and
  uninstall on the server, one at a time, double-click safe, uninstall signs remote connectors out), W3-6 meeting W4-10, the LA-2 fix, Security's fixes (W6-13,
  W6-9, W6-21, W69-1 read_url on file: addresses, W6-NEW-1 nothing written into .git, W613-2), Builder A's d790667 (W6-14, W3-6 final, W3-6b), W614-1 (a confirm
  card is never cut: code and action cards over 2,000 characters are refused, content cards are cut with a visible note), W3-3 and LA-4b (Auto still asks for
  a new tool, a schedule that may change things, a local connector), W6-7 (hints only; run_command always PowerShell), W6-8 (servers go to start_process),
  W33-1 (the schedule card shows its prompt), W4-14 (mode text from the tools really given, `leave_plan_mode` window-only card to Ask, `ask_user` guard,
  no-folder notice) and QA's fixes for W6-7, W6-8 and W33-1.
- On the side branch `claude/builder-b-v018-rc-parts` (375d368, NOT gated by me): the main 9c5ac84 merge, W4-9 (06b9d8c) with its blur fix, W6-20 (the 12 MB
  browser answer route), the W3-6b light-theme contrast, and the narrowed `asksToRunCommands`.

**Open items**
- Parked runner commits on `claude/builder-b-runner-wip` (head 0f0e5a4): 651ef6c (unit tests in two steps, the guard and kit files serially with
  CLAUDE_PROJECT_DIR unset), 3d046b5 (4-minute silence watchdog), 0f0e5a4 (the runner lists only `*.test.js`; the earlier version ran every helper and
  fixture, including servers that never exit, which is why its first unit run took 912 s and failed). Not run end to end yet; `node scripts/unit-tests.mjs --list`
  prints the split (78 parallel files, 18 guard and kit files). Needs one clean run and a gate before it goes anywhere; Tech Lead and Security review it (the gate is a control).
- Not started, moved to v0.1.9 by the owner: W6-12 (task list beyond the prompt), W6-16 (skills and connectors scoped to a folder), W6-24 (sites that refuse framing
  in the browser panel), W6-10/11 (capture and inspect a page, compare two pages), W2-9 (a worktree per code chat, ADR-002; stop and tell the Chief if it needs a
  `neverBrowse` exception), W6-6 (install a tool from any GitHub repo; HIGH, needs Security's sign-off). W5-1d was skipped on purpose (guard work, with K-2).
  W4-11 went to Builder A. PV-3 (fake provider scripting tool calls) was not needed: the scripted HTTP provider in the tests did the job.
- QA's gaps 10 to 13 in my areas: I was never given their text, so I cannot list them here. Read them in QA's sign-off notes (`docs/signoffs/*/qa.md`) and the
  Chief's gap list.
- Known small things: `BUNNY_ALLOW_LOOPBACK_DOWNLOAD=1` (test-only, turns off every address check; Security suggested renaming it) is still there. The edit
  card for `edit_file`, `multi_edit` and `download_file` is cut with a note when long, not refused (Security may want it refused). `run_command` in Auto shows no card,
  so a long command runs there (Security accepted that). The W4-9 blur e2e test was not proven to fail without the fix. Under a heavily loaded PC the gate's unit step
  can fail in the four guard and kit files (the guard's 6 s deadline); they pass serially with CLAUDE_PROJECT_DIR unset.

**Lessons**
- Never chain a push after a gate with `;` or on its own line: chain it with `&&` after a gate that exits non-zero on failure, or push by hand after reading the
  output. I once pushed a commit whose gate had failed (a94c3c3, a renamed test title the feature list named); I fixed forward, not by rewriting.
- Never pipe gate or suite output into `head` or `tail`: when the reader exits, the writer can block, and the run looks hung. Write to a file and read the file.
- Only one full gate or suite at a time on this PC, and ask the Chief first. A flag the script does not have yet still runs the script: test a new flag in a
  command that cannot start the real work.
- Edit with the Edit or Write tool, not through shell quoting: backslashes in regexes and `\n` in strings were eaten four times.

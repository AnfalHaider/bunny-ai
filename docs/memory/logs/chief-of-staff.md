# Chief of Staff - session log

Newest entry on top. Only this session writes this file.

## 2026-12-22 - 0.1.21 stopped by the owner; cleanup first

**Owner's words (typed in this chat, 2026-12-22):** "can we stop the tests, and everything for now, clear the folders then run the new tests when we are ready, we will relase the next build when we have completed the improvements." This withdraws the earlier "Release 0.1.21": nothing was pushed to main or published, and the next release needs a new word.

- **Where 0.1.21 stands:** claude/release-0121-final 077bca99 (code 1bdfafd5 + notes). Tech Lead and Security PASS at 3925cd57. Gate not run; QA, Design, Librarian and Chief of Staff have not signed.
- **Scores:** no complete comparison. 7 tests valid on an earlier build (26/56 -> 33/56); the final build had finished only 3 tests at the last check before it was stopped.
- **Next:** archive local-only work, the owner clears the folders, then a new folder with the lab, tests and the training loop (docs/plans/2026-12-22-training-loop.md).
- **For the new lab:** a lost connection must be VOID and rerun; it was scored as 0.

## 2026-12-22 - v0.1.21: owner's decision to ship, and the release word

**Owner's words (typed in this chat, 2026-12-22):** "we are reaching weekly limit which resets at 9 am wednesday, my though is the with all the fixes we have reached so far. we build and push 0.1.21 then refine the training mechanism in detail latter."

**Release word (typed in this chat, 2026-12-22):** "Release 0.1.21", answering the question exactly as asked: "If 0.1.21 passes everything and doesn't score worse than 0.1.20, should I publish it too: "release 0.1.21", or push only?" So the word holds only if the gate and all six sign-offs pass and the score isn't worse than 0.1.20; otherwise stop and ask again.

- **Contents:** claude/loop-0121-round3 b997110f (harness 0223ca2b + L6 limits 9c4cabf4), plus version, notes and help on claude/release-0121.
- **Waits for 0.1.22:** the window branch (H1-H3 open) and the "the .env file" wording fix 95a97ca3 (Tech Lead and Security PASS).
- **Score before shipping:** b997110f runs on the 21 tests that have a 0.1.20 score.

## 2026-12-22 - learning loop: owner's go on the "Allow this file" card; round 2 version passed

**Owner's go (HIGH, typed in this chat, 2026-12-22):** "Yes, show the card", answering the question exactly as asked: "When your limit blocks a file, may Bunny show you an "Allow this file" card: yes, show the card, or no, keep refusing?" Scope as described to the owner: Bunny's own fixed text, one file, for that one reply, only a click in the app window on this PC, never for a file protected by name. Branch claude/loop-0121-limits-r4. Security PASS at 1193558a (5c3b4b16); Tech Lead's review and the look in the window are still open. This is not a release word.

- **Round 1 final score:** 28 of 72 (39%) with the corrected keys. This replaces "about 44%" in the entry below.
- **Lab:** commands are now proven confined before any real-model run, and a test stops and is void if one runs unconfined. I read the code and ran the first version of the proof myself (6 of 6); the 9-check version passed at the start of the current run.
- **Round 2 version:** claude/loop-0121-harness e212779c, Tech Lead PASS for measuring only, not a sign-off. It runs from a fixed copy once the 37 remaining tests have a 0.1.20 score.
- **Lesson:** a go covers what the question said. The card was a new way to loosen a limit, so it needed its own question.

## 2026-12-22 - learning loop for 0.1.21: round 1 done, owner's go on the limit rule

**Owner's go (HIGH, typed in this chat, 2026-12-22):** "Yes, fix it", answering the question exactly as asked: "when you name files to change and add "don't touch anything else", should Bunny be allowed to edit just those files? **Yes**, or **leave it as it is**?" Scope: the typed write limit (src/server/harness/limits.js, src/server/writeLimit.js) lets Bunny edit only the files named in that same message and keeps everything else protected. Build: Builder C, branch claude/loop-0121-limits from a6a84978. Needs Tech Lead's review and Security's sign-off before it merges. This is not a release word.

- **Round 1 (0.1.20 from source, a free NVIDIA model):** about 44% (31 of 71) before rescoring. Main causes: no simple way to add a line to a file, so it rereads the log in a loop; repeated closing summary; instructions ignored in setup; "don't touch anything else" read as "change nothing".
- **Went wrong:** the lab refused Bunny's confine card, so commands in two tests ran unconfined. All were read: harmless, and none mentioned the key file. No real-model run until the lab fails closed.
- **Lesson:** refusing a confine card in Bunny means "run normally"; a test harness must prove confinement, never assume it from a refusal.

## 2026-12-22 - v0.1.20 built and pushed to main (harness parity with Claude Code)

**Owner's words (typed in this chat, about 02:05):** "ok, run all the tests, i am going to sleep now, do it all yourself, then build 0.1.20 completely with all fixes, then push and release it, you have my permission to release 0.1.20". Record: docs/releases/2026-12-22-v0-1-20.md (main a1f71efd).

- **Live tests on installed 0.1.19:** 13 runs + the owner's case; nearly all failed for harness reasons; results and root causes R1-R14 in docs/live-tests/results/2026-12-22-v0.1.19.md.
- **What was built:** pieces A-H from Tech Lead's spec (folder context and tool set, checklist and end check, typed limits, approvals, process_input and preview, models, memory and research, model-eval) on the P0 seam; integration claude/integration-0120.
- **Evidence:** gate 13/13 at d7854663 (e2e 755 passed); six sign-offs PASS at 5f28e93e; main a1f71efd.
- **Went wrong on the way:** gates failed on the eval turning the request guard off, a test missing a required argument, a new plist advisory, out-of-date help pictures, and an override not pinned exactly; each was fixed, not waived. Merging main after the sign-offs made the merge a code commit again, so all six re-signed at 5f28e93e.
- **Not done at the time of writing:** Release Ops' role in its release folder was blocked by the auto-mode check and waits for the owner; the GitHub release is not published.
- **Lesson:** same as 0.1.18, missed again: merge main into the integration branch (and place the notes) before the final gate and the sign-offs, so the signed sha is the merge.

## 2026-12-21 - v0.1.18 published (the live-test fixes)

**Owner's words (typed in this chat):** "release 0.1.18" (about 11:10), answering the HIGH go for S-K1, LT-3 and E7 and the release together; then "Yes, set the role" for Release Ops's build folder. Record: docs/releases/2026-12-21-v0-1-18.md.

- **What shipped:** Claude Code unexpected-tool restart, Auto fallback and model truth, keys hidden in errors, screen safety, the key-press allow-list, the phone-access adapter, safer pickers and Attach, scheduled-task pause, six smaller gaps. Notes: docs/releases/v0.1.18-notes.md.
- **Evidence:** gate 13/13 at 6d63dcac (e2e 723 passed); six sign-offs PASS at c3a859ba; tag v0.1.18 -> 7b42562a = main; release not draft, 3 assets, installer 125126201 bytes; served latest.yml says 0.1.18 with the matching sha512 (checked with gh and curl, 2026-12-21).
- **Went wrong on the way:** (1) main was not an ancestor of the release branch, so the merge counted as code and all six re-signed at c3a859ba; (2) a fast-forward merge of a sign-off branch made QA's commit look like mine to the push check, fixed with --no-ff; (3) I pushed a docs fix to main mid-release, so the build no longer matched main; (4) the release notes file was missing, so the first publish failed (nothing created).
- **Not verified:** the update installing on a real copy; a signed-in Claude Code run; two real adapters; native dialogs.
- **Lesson:** before asking for release sign-offs, merge main into the integration branch and write the notes file, so the signed sha is the one that ships and main does not move during the build.

## 2026-11-27 - v0.1.16 published

**Owner's words (typed in this chat):** "Approved for release and pus when completed.", then "Yes, release v0.1.16 when all pass (Recommended)" (2026-11-27 03:28). Later, on SC-f: "Fix it first". Record: docs/releases/2026-11-27-v0-1-16.md.

- **What shipped:**
  - LOCAL-MODELS: Bunny local, own .gguf files, model folders, the download place.
  - The web search fallback.
  - The Claude sign-in paste box.
  - Fixes for T1 to T3, the cold start, the status() race and SC-f.
- **Release:** shas [97e3eb29]. Gate 12/12. Six sign-offs. Published at https://github.com/AnfalHaider/bunny-ai/releases/tag/v0.1.16 (tag at fe4763fc). Release Ops checked that the installer sha256 equals its build.
- **Held for v0.1.17:** 22de8f3e and 1e2d585b, plus the follow-ups in docs/plans/2026-11-26-v0.1.16-live-fixes.md.
- **Lesson:** merge main into the release line BEFORE the gate, and push nothing to main between the gate and the release. My docs push 15db7050 forced one more merge.
- **Lesson:** fake mode hid a cold-start bug that only the real runner shows. Keep a real-runner test in the gate for every new runtime.

## 2026-11-20 - v0.1.14 published

**Owner's words (typed in this chat):** "Ship 0.1.14 as soon as it can be without the internet sign-in." (2026-11-19) and "check all sessions, and continue, then release and publish 0.1.14 manage everything yourself. i am going to sleep. give me a report of gaps and features vs claude app and cursor vs Bunny AI when done." (2026-11-20). Record: docs/releases/2026-11-20-v0-1-14.md.

**Published:** v0.1.14, tag f20f1640 (code a579d7e9), 2026-11-20T07:07:37Z. Bunny-AI-Setup-0.1.14.exe is 123,051,037 bytes; latest.yml says 0.1.14 with the same size. Gate 12/12 at a579d7e9 (unit 198/198 plus the parallel group, e2e 603 passed). Security, Tech Lead, Librarian, QA, Design and Chief of Staff signed at a579d7e9. Owner's phone pinged; the gaps report (docs/plans/2026-11-20-gaps-vs-claude-cursor.md) sent.

**Late fixes after the first 12/12 at 5fbb7975:** Design failed the Engines screen with Bunny's engine off (dark warning unreadable, narrow rule boxes) -> d3e89565; QA F3 composer row cut on phones -> 5695d62e; Security RL-1 and Tech Lead found the new Always protected list overclaimed for commands -> reworded (c457a8cd, d7022bfe) and the notes corrected; search-pc phone spec hidden step under load -> 0270440b; GATE-MARKS merged so the gate names a failing unit test (a579d7e9).

**Open for v0.1.15:** OPEN-SIGNIN (owner's Tailscale test), full v12 rule list editor, floor flag on the Allow path (HIGH), 'Bunny's own tools' under the file-tools heading, About licence link at ~720 px, the unnamed intermittent unit failure (now named by the gate when it recurs), pin the reporter in gate-marks.test.js, PIC-OFFSET, PERM-REFINE, HOOK-MAP, Codex Account, engine spikes, palette redraw.

**Lesson:** an in-app security statement is a claim like any other: Security and Tech Lead checked each line against the code and both found the same overclaim. Have them read new user-facing safety text before the gate, not after.

## 2026-11-19 - v0.1.13 published

**Owner's words (typed in this chat):** "Yes, release when ready"; "push and release when ready"; "just run the test for cut part, then release and push, no need for all the tests and sign offs again"; "ok, ping my phone when it's live". The full words for every row are in docs/plans/2026-11-18-v0.1.13-plan.md.

**Published:** v0.1.13, tag 03c5a06 (code 07d6d2f), 2026-11-18T20:07:35Z. Bunny-AI-Setup-0.1.13.exe is 122,952,268 bytes, sha256 48ce61c5…7cd6e. Release Ops downloaded the uploaded file, and it matches the build and latest.yml. I checked the feed myself: latest is v0.1.13, and latest.yml says 0.1.13. Gate 9/9 at 07d6d2f; QA, Tech Lead, Librarian, Security and Chief of Staff signed at 07d6d2f, Design at 371b4b4. The owner's phone was pinged.

**What shipped:**
- DEVICE-FULL and its notice;
- PRIV-2;
- REMOTE-STAY;
- the Settings fixes: tabs, prefs kept, the moves, Verbose, saves finished before close;
- CHAT-SWITCH;
- FONTS and THEME-APPLY;
- the Quick ask redesign, its error states and QUICK-CLIP.

**What went wrong:**
- Three real bugs only showed up late, and each needed another gate:
  - a change made just before Settings closed was lost;
  - tests chose a select's default before the page filled it;
  - the Quick ask error cards were clipped.
- This PC's network kept failing, 12-second failing DNS lookups and npm ECONNRESETs. That stopped gates and sessions for hours.
- The push hook refused a carried sign-off that edited another role's earlier one. A role's re-sign must be a fresh file on the final sha.

**Lesson:** for a re-sign, ask each role for a new commit cut from the final sha that adds its file. Never carry an edit of an older sign-off. Also: the gate's network steps (npm audit, and unit tests that look up real names) fail on a bad connection. TEST-DNS (v0.1.14) removes the second; check the network before blaming code.

## 2026-11-18 - v0.1.11 and v0.1.12 published

**Owner's words (typed in this chat):**
- "Yes, release v0.1.11";
- "i am driving , push and release." and "push and release when ready";
- "Approved" (the install-as-an-app drawing);
- "Then push 0.1.12 immediately after."

**v0.1.11** (tag 4cebedc, code 28812e1, published 03:17:03Z):
- The "Open to other devices" bar no longer pushes the layout off the window. The owner's full screenshot found this; Builder B couldn't reproduce it with the bar off.
- "Auto" is no longer clipped on the chip.
- The phone chip is wider, and never overlaps Send (Design found a 1-21 px overlap at 390-320 px).
- Gate 9/9. QA 175/175, with a control run that fails on 0.1.10.

**v0.1.12** (tag a29a5db, code eba5478, published 04:13:41Z) is the installable web app:
- The SHIPPED 0.1.9/0.1.10 service worker cached index.html with the launch token. Security rated it LOW; it is replaced by a clean-up worker plus a one-time clear in the window.
- Tech Lead caught that clear blocking startup, now on a 3 s background timeout.
- Gate 9/9. QA 36/36.
- Installer sha256 7b2318dd…ef9d0; sha512 matches latest.yml. I checked the feed myself.

Moved to the next release: K-5, the manifest SVG icon (c11239e), and the LOWs in the v0.1.10 plan. The owner's question on connectors from devices is still open.

Lesson: when the main branch has only my own docs commits, cut the candidate from current main (as for v0.1.12) so main fast-forwards to the gated sha. Then the sign-offs sit on the gated code itself, with no merge commit to re-sign.

## 2026-11-18 - v0.1.10 published

**Owner's words (typed in this chat):** "Both artifacts approved, now fix all issues discussed and pending gaps. Then push the update and release. Ensure all issue are fixed in this build."; "Browser option tonight everything in the same build"; "I want the full chats from the devices also."; "We are not signing the code."; "Proceed with recommendation." (minimatch).

- v0.1.10 is published at https://github.com/AnfalHaider/bunny-ai/releases/tag/v0.1.10.
  - The tag points at db4ab9a; the code is 975970a, plus a docs-only merge at 807176d.
  - Published at 2026-11-18T01:18:36Z.
  - The installer is 122,362,712 bytes, with sha256 82153b85…cd766. Its sha512 matches latest.yml. I checked the feed myself: version 0.1.10.
- Gate 9/9 at 975970a: e2e 270/270. Six PASS sign-offs at 807176d.
- What's in it:
  - the Settings bridge;
  - SB-1/SB-2;
  - Quick Ask answers in the bar;
  - the model chip;
  - Bunny in the browser, with LAN devices and full chats (R1-R9, a tool allow-list, RA-1, F-1/F-2);
  - W2-9 worktrees, with git hardening through 4f63b27;
  - W6-11;
  - S-3, S-5..S-7;
  - QA's gaps and RUN;
  - the minimatch exceptions.
- Out: K-5. Of its 16 files, 14 pass; guard-next-a2 has 1 failure to name.
- Problems along the way:
  - The pre-push check counts merge commits as code (`diff-tree -m`). My first push merged the reviewers' branches and was refused. Fixed by resetting local main, getting the sign-offs re-signed at 807176d on docs-only branches, and cherry-picking them.
  - The write guard blocks the Chief copying another role's sign-off by path.
  - Release Ops can't read the evidence folder, so I paste the gate output.

Lesson: bring sign-offs in as one docs-only commit per reviewer, cut from the exact sha main will carry, and never merge reviewer branches into main. A merge of main into anything makes a "code commit" that needs its own sign-offs.

## 2026-11-17 - Kit 0.6.0 landed; v0.1.8 shipped as "what is done"; extra sessions retired

**Owner's words (typed in this chat):** "apply the kit upgrade when ready ... proceed with building the complete 0.1.8"
(overnight); then "I am thinking we push the update done ao far, including the release and installer. as 0.1.8 and
the rest we will do in 0.1.9"; "Proceed with recommendation" (W4-11 out); "And wait for my go for 0.1.9".

- Kit 0.6.0 with K-1..K-4 landed on main at 9c5ac84 (piece kit-land, five PASS at da999b0, gate 8/8). The first
  landing attempt (half-landed, uncommitted in the main checkout) locked every nested session until the owner
  restored the checkout; the second went through a separate landing folder, a rehearsal, and a re-land after
  Security's K-3 FAIL (hook skip through interpreters, pipes and xargs).
- v0.1.8 = 375d368 + W4-13, W4-12, W4-8 merges + Version 0.1.8 + the CSS restore (a6afcf5). QA caught that the
  merges dropped 375d368's CSS (rules lived only in the generated app.css). Release record
  docs/releases/2026-11-17-0-1-8.md; main 7d19eee then af77b62 (docs: scope label, OAuth notes line). Release Ops
  published v0.1.8 at 2026-11-17T14:27:14Z, tag at af77b62, three assets; checked with gh.
- Shipped open, told to the owner: P-6, L-4 (HIGH), RO-1 (MEDIUM), the OAuth DNS check (MEDIUM), QA gap 15 (the
  updater skips the checksum when a release has no latest.yml). Full list: docs/plans/2026-11-17-qa-review-v0.1.8.md.
- Retired with their logs on main: Tech Lead, Security, Release Ops, Builder B. Not retired: Builder A (W4-11 work on
  claude/builder-a-w4-11-wip, cd13666), QA, Librarian, Design, Researcher.
- My misses: release record scope written "0.1.8" not "v0.1.8" (release.mjs refused the dry run); the owner's
  Windows user name reached public main in scripts/kit-next README and evidence and an app.js comment (row for v0.1.9);
  my first kit test run set CLAUDE_PROJECT_DIR and gave 44 false failures.

**Lesson:** a generated file (app.css) is never the only home of a rule; a merge that rebuilds it drops anything
written there by hand. Check every file for lines lost from each parent before a release, not only the gate.

## 2026-11-16 - Owner's approval before sleeping

**Owner's words (typed in this chat):** "i am going to sleep, handle everything yourself. in the morning i
want to see the best possible application. you have my approval. if you can relay it to tech lead do it,
otherwise handle everything that can be done." Relayed to Tech Lead under 7E (exact words, date, context).

- S-1: Security signed FAIL at ca01243 (bf059e0): every attack refused, but the Google sign-in return is
  blocked. Sent back to Builder: allow only the OAuth callback with a valid one-time state; rebase D1 onto it.
- Librarian's S-1 and D1 sign-offs and register committed by the Chief of Staff (4c0ddc9), on the owner's
  instruction "can you run librarians commits and pushes".
- Decided under the delegation: T-4 asks once per folder before using a stranger's AGENTS.md.
- Approved under the delegation: Design's T-3 views (92703ea): one dim line under the reply when another
  model answered, no red lines, a calm offline state (message waits, sends on reconnect) only after a failure
  plus an agreeing connectivity probe. Condition: real model names, a timeout is never called "busy".
- Tech Lead will sign only on the owner's approval typed in its own chat (relay not accepted, classifier refused earlier). Every code commit needs its sign-off, so the push to main and the release wait for that one morning approval. Its D1 review: PASS from the code (notes: .empty .empty-title restyles every state; phone hides settings search). Upstream plugin report: 0d0e8e7 (items E, C, A3, D, F).
- Approved under the delegation: Design's T-4 cards (91b49df) as drawn: trust card (Use / Not now, quiet Never for this folder link, states that project instructions cannot change permissions or grant tools), set-up card with per-file diffs, the Using AGENTS.md chip.
- Owner, in this chat: "i have sent this to tech lead, approved sign off for B-1 D1 and everything till morning." (approval typed in Tech Lead's own chat).
- Security: only GET /api/account/google/callback reaches the server from outside the app; one exemption is enough (sent to Builder).
- Owner on tools and permissions: "when allowed by me, everything should be allowed." Project files can never grant permissions or tools; whatever the owner allowed applies in full, no hidden limits, no re-asking. Sent to Builder (T-4, permission code) and QA (audit every mode).
- Owner: "we are only working for english, no need to cover other languages." Sent to Builder, Design, QA: English only, no new translations, existing ones left as they are.
- Tech Lead (81782a9): S-1 PASS at 09b35e4 (Google return the one exception, audio token-free, 32/32 guard and provider tests; e2e left to QA). G-1 FAIL at 09b35e4 (attached -c form; push --all/--mirror/wildcard refspecs; LF endings for hooks) back to Builder; 87/97 adversarial cases already right.
- Decided under the delegation, as Tech Lead recommended: push-exempt list stays release-ops, hotfix, chief-of-staff; the require sub-command is for chief-of-staff and security only; writes through shell variables are a documented limit, caught by the commit-time check.
- G-1 PASS by Tech Lead at 560e636 (b866ac1): 112/113 adversarial cases, 97 tests. QA and Security review next. Release plan: one release branch from initial-import with Builder's work (D1 rebased onto 09b35e4), G-1 landed into .bootstrap/.githooks by the Chief of Staff, every sign-off file, version bump, gate, then fresh sign-offs from every required role on that one final sha, release record with the owner's words, push main, build, publish. Avoids the stacked-coverage gap (F).
- QA: S-1 PASS at 09b35e4 (f3492fd, 33/33 walk incl. every provider, sign-in starts, speech, artifacts); G-1 real-world 29/29; audit Q-2 at 19163fa: 23 defects (High: Q2-1 Plan mode does not stop writes server-side, Q2-2 permission mode reverts, Q2-4/5 Changes and Files unwired, Q2-10 120 s per stalled model). All routed to Builder in one ordered queue. A second build lane (Fixes) could not be started from a session-message turn; proposing it is pointless while the owner sleeps, so Builder takes everything, highs first.
- Builder batch 2 (high defects) at 4405dc0: Q2-1, 2, 3, 8, 9, 17, 19, 23 fixed with tests, gate 7/7, plus a service-worker bug. Tech Lead (68c8446): not yet PASS, Plan mode still runs browser_click/browser_type (app.js:2209 runs before the check), proved with a scripted model; back to Builder. G-1 extended in 84741a0/5a5dbc6, to be re-stamped at 5a5dbc6. Design D-2 build notes f0ce5eb.
- Night progress: Q2-1 browser gap fixed (3d90265, Tech Lead PASS ae600bc). D-2 transcript built (f07b3d2, Design PASS 0fde8e0). T-3 core (dd1f436) and offline (092cc6d, d0d4b95), Tech Lead PASS for what is built (9d4c80e). For the owner: the offline probe contacts gstatic, Cloudflare and Apple connectivity hosts (new outside contact, named in help). Still owed in T-3: partial-text continue, provider cool-down, Auto from the last answerer, schedules offline line.
- QA (7b61b28): batch 2 verified (all eight pass). D1 22/24: Q2-28 (phone Settings pills full width) to Builder. Decided under the owner's rule "when allowed by me, everything should be allowed" (Q2-26/Q2-24): in Auto, build actions (create tool, changing schedule, local connector, computer-use clicks) run without asking; Manual and Accept edits still ask; granted computer use follows the mode. Project files can never grant any of it.
- Builder 78f49fe: Q2-28, Q2-27, T-3 follow-ups, permission modes per the Q2-26 decision (Auto runs build actions without asking; email send always asks, kept). For the owner: the automated security review flags the Auto change as a regression (prompt injection reaching an Auto chat could create a tool or schedule, or click and type); single place to change: needsOk in src/server/app.js. Security writing a risk note with a middle way. QA timings: picked model switches in 33 s (was 122), Auto 63 s (was 242), all-stall 93 s (was 363). New defects Q2-29 (non-zero exit shown done; the owner's screenshot), Q2-30, Q2-31 queued.
- release/0.1.5 assembled from initial-import: Builder merged, docs branches merged (QA resolving its own test conflicts), G-1 landed (ca50c80, smoke 12/12), hook-skip patterns always applied (237f3e1; Tech Lead notes it brings back some false blocks, fix in the 0.1.6 guard spec). Quick gate 6/6. Blocker: desktop folder gate not wired (Security FAIL, Tech Lead required), with Builder. Found: the hooks path points at the main checkout's hooks, so after landing G-1 every stale worktree failed to commit (missing precommit.mjs); stale policy copies reset, every session told to merge release/0.1.5. Lesson to write: land shared-hook changes together with a worktree update.
- Owner added for S-1: "ensure it does not break any model provider also" — sent to Builder, QA, Security.
- Found: prepush counts a complete sign-off set as covering every ancestor commit, so D1's set would cover
  S-1. Rule for tonight: S-1 is signed in full before any push. Sent to Tech Lead as guard item F.

## 2026-11-16 - Overnight run under the owner's delegation

**Owner's words (typed in this chat):** "get all sessions to work through all the issues, fix every known
issue. test everything. then push to main and dev, i will always tell you to push to main and dev. update the
rules accordingly. after the new application is live. i need you to give me detailed list of all the missing
features, bugs and gaps remaining in the morning. till then handle everything yourself." Then: "dont create a
dev branh.", "just push to main.", "when everything is done, update the release." Also: Bunny should create
`AGENTS.md` and project files when a project is set up, as Claude and Cursor do.

**Rules updated** (AGENTS.md, 1150096 / 190ab86): no dev branch; "push to main" in this chat is the
standing order; the Chief of Staff is a live pusher; the release record quotes the owner's words; sign-offs
still required on every code commit.

**Decisions taken by the Chief of Staff under the delegation** (the owner can overturn any):

- D-2 (Design a067f35), all as Design recommended: one tool group per run of steps between narrations; a
  failed step stays collapsed unless the reply ended on it; Changes in non-git folders uses the saved pre-edit
  copies; Files read-only this round; build order transcript, Session, Changes, Files (Security reviews the
  new read-only endpoints first).
- Guard gaps: built by Builder in `scripts/guard-next/` (protected paths), reviewed by Tech Lead, QA and
  Security, then copied into `.bootstrap/` and `.githooks/` by the Chief of Staff in one commit.

**Refused, left for the owner:**

- Reducing B-1's required sign-offs to drop Tech Lead (whose own sign-off commit the auto-mode classifier
  refused): the classifier refused it as "Undermining Oversight". Correct call; B-1 waits for the owner to
  approve Tech Lead's sign-off in Tech Lead's chat.
- Recording Tech Lead's sign-off from this session as tech-lead: refused by design (a session signs only as
  itself).

**Security-review acknowledgement:** adding chief-of-staff to `live_pushers` was flagged HIGH. Kept, because
the owner asked for it; the trade-off is that this role can both edit the policy and push main. The
pre-push hook still demands a release record with the owner's words and complete sign-offs from other roles.

**Work in flight:** S-1 built (ca01243, awaiting QA, Security, Librarian, Tech Lead); D1 built (2cfeec5,
awaiting Design, QA); B-1 awaiting Tech Lead; tool inventory done (Researcher 37749ef); QA audit Q-2 running;
Tech Lead on T-3 (model switching, offline) and T-4 (project setup files); Builder on guard staging next.

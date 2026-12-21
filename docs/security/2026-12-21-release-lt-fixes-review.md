# Security release check: release-lt-fixes at 2f6af409

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff.

**Candidate:** `claude/lt-integration` at 2f6af409, on 9ecc2561 (release 0.1.17). The Chief of Staff reports the gate passed 13/13 there.

**Verdict: PASS from Security.** This doesn't replace the owner's go on the HIGH pieces listed below.

## Pieces and ratings

| Piece | Signed at | Rating |
|---|---|---|
| sk1-computer-keys | cfe06600 | **HIGH** (a security control: what reaches PowerShell) |
| lt3-screen-safety | cfe06600 | **HIGH** (a security control: the look-first rule and walls) |
| lt3-followups | cfe06600 | MEDIUM (rides with LT-3) |
| e7-lan-adapter | a7ca7718 | **HIGH** (remote access: which network phone access opens on) |
| lt-d (E5, E6, E8 to E11) | 70d8e906 | MEDIUM |
| lt-c-attach | a7ca7718 | MEDIUM |
| lt1-remotetrigger (LT-1, E13) | 802c2bbc | MEDIUM |
| lt2-auto-fallback (LT-2, with E4) | c7147231 | MEDIUM |
| lt2-sec-followups | 4ff8fa23 | MEDIUM |

## Since my a7ca7718 integration check

**Merges.** None of them changes signed code.

| Merge | Brings in | What `git show --cc` shows on `src` and `electron` |
|---|---|---|
| 12acea20 | lt1 at 564adf4e | nothing |
| 45f6b177 | lt2-on-e4 at c7147231 | two clean unions in `app.js` (below) |
| 3870a95c | lt1 at 802c2bbc | nothing |
| 66c8d9f2 | lt2-sec-followups at 4ff8fa23 | nothing |

The two unions in 45f6b177's `app.js`:
- The `sessions.update` call keeps lt-d's `contextReal` and drops `providerId`/`model`, as LT-2 intends (the model is written only after it answers).
- `logStep` keeps LT-2's model line, and lt-d's `hookReports` loop follows it.

**My merge warning is met.** At 45f6b177 and at 2f6af409, `claude-code.js` has both:
- LT-2's `INIT_NEXT_STEP` sentence (line 27, used at 293);
- E13 at 802c2bbc: the two `stopped || signal?.aborted` checks (343 and 345), `spawnPlan(resumeId, plan.retry)` (346), and the `notice` event (349).

**Commits outside any signed piece:**
- **1ec204cf.** Test only (`test/browser-kind.test.js`). Each case now reads the page before clicking, as LT-3's rule against clicking an unread element number requires, and the fake pages list the elements. No assertion was removed or loosened.
- **7a565334.** One CSS rule moved to `docs/design/bunny-app-bindings.css`.
- **0463851c and 2f6af409.** `chat.js` `openSession` repaints the model picker for a chat with no model of its own (`else renderPicker()`), plus e2e. Display only.

## Checks at 2f6af409

I ran these test files with `node --test`: 125/125 pass.
- electron-parses
- browser-kind
- lt1-init-retry
- engine-app
- engine-events
- lt2-credits
- schedule-failures
- attach-files
- chooser-gate
- lan-adapter
- screen-safety
- computer-keys
- hook-step-e10

I didn't run e2e or the gate myself; the Chief of Staff reports the gate result.

## Open items for v0.1.18 (none blocking)

- lt-c: compare `lstat` with the handle's `dev`/`ino`, so a file swapped for a link after the check isn't followed.
- E13: use `--fork-session` on the first start of a resumed chat. First confirm the flag exists in the pinned 2.1.311.
- LT-2 N3: empty `keyRests` when a key rest ends.
- 0.1.17: the 10-minute `knownCache` gap.

## Re-check at ca1eab2b, the final sha (supersedes 2f6af409): PASS

- **No code changed.** `git diff --stat 2f6af409 ca1eab2b -- src electron test scripts package.json package-lock.json .bootstrap .claude` is empty.
- **What was added:**
  - builder logs and lesson L009;
  - five pictures and their `pictures.json` entries;
  - 46 lines in `e2e/pictures/scenes.mjs`;
  - 19 lines of README help.
- **The picture scenes use the invented profile.** The provider key is `sk-test-000000000000`. I looked at `phone-adapter.png` and `automation-status.png`: they show an invented address (192.168.1.20) and invented tasks, with no real network name, chats or keys.
- **The README's browser bullet matches the code.**
  - "Look first, and again after each step" is the look-first rule.
  - "Stop at a CAPTCHA or a sign-in page, never solve a bot check or type a password" is the walls.
  - "Posting, sending, liking, following, buying, deleting always ask first, in every mode" matches `SEND_EN` in `screenSafety.js:65`, which covers those words and more, and `needsOk`, which always asks for a send.
- **The adapter and Attach bullets match E7 and lt-c.** The adapter bullet says a VPN reaches everyone on it and a passcode is still needed.

## Re-check at aea9f5eb, the final release sha (supersedes ca1eab2b): PASS

- **6d63dcac "version 0.1.18".** The three `version` lines in `package.json` and `package-lock.json` change from 0.1.17 to 0.1.18. No dependency changes.
- **a9df3f88 and aea9f5eb.** The README and one `pictures.json` alt text now name the Settings path as "Use Bunny in a browser" instead of "Phone access". Text only.
- **Checks.** Nothing else changed: `git diff --stat ca1eab2b aea9f5eb` lists only these four files. I ran no tests, as asked, because the gate was running; the Chief of Staff reports 13/13 at 6d63dcac.

## Re-check at c3a859ba, the push sha (supersedes aea9f5eb): PASS

- **What c3a859ba is.** A merge of aea9f5eb with origin/main at 58706b1b. Its parents are aea9f5eb and 58706b1b.
- **What it adds.** `git diff --name-only aea9f5eb c3a859ba` lists 10 files, all under `docs/`: the v0.1.17 release record, its evidence and its sign-offs. No code changes.
- **Why re-sign.** The pre-push check counts this merge as code, so the sign-off has to be at c3a859ba.
- **What follows it.** `claude/release-0118` (1f313baa) adds only docs after c3a859ba.
- **The HIGH pieces' go.** For sk1-computer-keys, lt3-screen-safety and e7-lan-adapter, the go is recorded by the Chief of Staff in the 0.1.18 release record, not checked by Security.

---
piece: release-0.1.21
role: tech-lead
sha: 8644d8b5
verdict: PASS
date: 2026-12-23
---

Release 0.1.21 at 8644d8b5 (branch claude/release-0121-v2). Code I reviewed and passed earlier: src at 47b074b8 (chat.js bare tool calls and repeat nudge, repeatedText.js, checkNeeded.js, workspace.js CRLF edits, writeLimit.js, limits.js, the .bunny/plan.md wording fix).

What I checked myself
- git diff --stat 47b074b8 8644d8b5: five files, none under src: the picture keep-going.png, the 0.1.21 release-notes file, e2e/browser-lock.spec.js, e2e/helpers.js, e2e/ux-audit-0119.spec.js. So the src I passed is unchanged.
- The two test changes (read as a diff, not run) still test what they tested before:
  - browser-lock F-1 (both tests): a new openChatPage waits for #input to be focused before the model button is clicked. Steps and assertions after it are unchanged. The second test also sets modelFilter 'all' through the API first (setup only).
  - shortcuts and Settings tests: a new dialogTrapped helper waits for data-trapped="1" on the backdrop (set at src/ui/focus-trap.js:43 at 8644d8b5) before the first Tab. The Tab and inert assertions after it are unchanged. It adds a wait and removes no check.
- The 0.1.21 release-notes file: read the difference from 47b074b8. The Known limits wording agrees with the gaps I found in my limit-parsing probes (the change-nothing wordings; delete, remove, rename, move), and the added Follows-your-limits lines match the resolveFor change I read. I did not check every sentence against the code.

What I did not check
- I ran nothing: no gate, no tests, not the changed e2e files.
- keep-going.png changed; I did not look at it.
- The notes' lines on curly apostrophes, "Don't touch the tests: fix the bug in a.js", line endings and the plan file were not re-checked here.

What stays open (named in the notes, for 0.1.22)
- Wordings that set no limit and give no warning ("Review the code, change nothing", "Change nothing except X", delete, remove, rename, move).
- runner-alive (816051f8) is left out of 0.1.21, as agreed.

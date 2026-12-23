---
piece: release-0.1.21
role: chief-of-staff
sha: 8644d8b5
verdict: PASS
date: 2026-12-23
---

8644d8b5 is e6ab5966 plus QA's test-only merge 46b6a782; it sits directly on origin/main a6a84978 (0.1.20) and its src is the same as 47b074b8, the commit Security and Tech Lead reviewed (git diff empty). Gate 13/13 at 8644d8b5, run alone on a clean worktree, 2026-12-23 10:35 to 10:59 PM (docs/releases/evidence/2026-12-23-v0-1-21-gate.txt): unit tests pass, end-to-end 755 passed, 0 failed, 3 skipped. QA's 13 rows on 8644d8b5 pass; row N10A is a known limit that always passes, so 12 rows really test. All sign-off branches are cut from 8644d8b5 and add only their own file. Earlier failures, diagnosed and not waived: seven confine tests fail when TEMP is on another drive (pass with TEMP on C:); unit groups stopped on time limits while the PC ran at about a sixth of its speed (the app window was hidden; proven at 10:00 PM when it was opened: git start 290 ms before, 33 ms after); two end-to-end tests pressed keys before the page was ready (760c4453, 46b6a782: they now wait for a real state sign, no weaker expectation). The three claims of the notes the Librarian could not confirm I followed in the code: the not-enforced notice is live only (app.js 2982, chat.js 2155), no warning exists for the other wordings, and words said before a step are saved with the step. Unknowns: real models beyond the training runs, update install on a real copy, the 720 width. Open for 0.1.22: Don't delete/remove/rename/move sets no limit, curly apostrophe, other change-nothing wordings, a slow path pattern on very long text, an early message turns a Code chat into Chat, the model menu closes when the chat arrives, the focus trap starts one frame late, three expired audit exceptions (owner's file).

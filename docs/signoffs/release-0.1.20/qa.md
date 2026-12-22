---
piece: release-0.1.20
role: qa
sha: 5f28e93e
verdict: PASS
date: 2026-12-22
---

# QA sign-off: release 0.1.20

Signed at 5f28e93e (claude/release-0120-merge) = d7854663 + main docs only: `git diff --name-only d7854663 5f28e93e` lists 4 files, all under docs/, no code. The run below was on d7854663 and applies unchanged. Short QA pass on an invented profile only: data folder temp, BUNNY_FAKE_UPSTREAM=1, request guard ON, an invented folder (package.json, board.md, AGENTS.md, README.md, app/, docs/, out/), a scripted stand-in model, no real network, never the real profile. Script e2e/w0122-harness.mjs (on claude/qa-live-tests); output C:/bunny-pictures/out/qa22/h4.txt on the QA machine. 8 of 8 rows PASS.

- H1 folder-at-a-glance start PASS: the first request to the model already names board.md, AGENTS.md, README.md, package.json, app and docs, marks the project root, and carries "Read the files above ...". No file count was visible in the text (the spec lists one): not a blocker.
- H2 "summarise the board and save it in out/x.md" PASS: the model's write_file wrote out/x.md ("# X").
- H3 end check lists a missing item PASS: the model said "Done ... Left: Nothing." with no file; the next request carried what was missing (out/y.md), and the file was then written.
- H4 model name PASS: the stored reply holds model scripted-model-x and provider custom-scripted; the open chat page shows "scripted-model-x (Scripted)" under the reply; no page errors.
- H5 an Allow for this chat PASS: one permission card, which offered the kind; Allow for this chat lists "echo qa22".
- H6 Plan mode clears Allows PASS: after Plan the list is empty, it stays empty back in Ask, and the same command asks again (a card).
- H7 deleting the chat PASS: the chat had one Allow; after Delete the chat is gone and lists none.

## UNKNOWN (not covered)
- A real model: all answers were scripted, so how a weak real model uses the folder start, the checklist and the end check is not measured here (the live tests on the installed 0.1.20 do that).
- The "Bunny's check: not done" line when the file is still missing after the nudge; the limit chip and Lift; the picture-reading path; the model line on phone and in both themes (Design's O3 pass).
- The release gate's own result (Chief of Staff's run, 13/13) is not mine.
- Known for 0.1.21 per the Chief, not blockers: checklist keeps "keep going until it passes" as a step; task-doing.png wording; N3; N-G1.
- Observed, minor: the H3 chat made 5 requests to the model for 3 scripted steps (extra nudges after the queue ran dry); not checked further.

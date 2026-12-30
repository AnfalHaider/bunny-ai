---
piece: release-0.1.26
role: qa
sha: 3e60728477c1790510cdc5b3ebb8656f787e1dab
verdict: PASS
date: 2026-12-30
---

QA sign-off for release 0.1.26, code sha 3e60728477c1790510cdc5b3ebb8656f787e1dab (claude/release-0126-ship2 at the time of writing; nothing pushed by QA). Date 2026-12-31. Invented profiles only (copies of an invented 0.1.25 profile, temporary data folders, a fake or stand-in model); the owner's installed Bunny, its data folder and Ollama were not touched. No account button was pressed.

VERDICT: PASS, for exactly what is listed under "Checked" and nothing more. The built app has NOT been run yet: the light check on the packaged app comes after this sign-off and will be reported separately. A gate failure, lost data or an open security finding would still stop the release.

Gate (reported by the Chief, from Tech Lead): 13/13 at this sha, one run 03:05-03:35, page tests 1014 passed, 0 failed, 0 flaky, 3 skipped, unit step passed. QA did not run the gate for this sha.

## Checked (the old-data check was on 053eaf00, NOT on this sha)
Invented 0.1.25 profile, copies only; 0.1.25 and the new code read the same data, one process at a time:
- On 053eaf00: opening a copy changed or created 0 files, no log errors, 6 chats. 63 differences against what 0.1.25 reads, all explained: version, schedule next-run time, the context figure of the shortened chat (37 -> 71: the last exchange is now sent verbatim), and added fields only (keyRefused/keyCheckable on 25 providers, a label on 3 artifacts). No chat, message, project, memory, rule, setting or artifact content differs. The original profile stayed identical to its manifest.
- Killed reply on 053eaf00: the draft is kept, shown as a stopped reply with the unfinished-step note, "continue" works, the model is told the words were stopped and the step may already have happened; 0.1.25 opens that copy afterwards (all messages, no error).
- Earlier shas (2fcd989e, 29727301): all six data kinds, the way back to 0.1.25 (reads a copy the new code wrote to; every list identical), artifact star / group delete / restore, key-mark states, shortened-chat summary as data in a user turn, an older chat with Bunny's own data folder (opens with history, folder removed with a note, read refused).
- Changed since 053eaf00 to this sha: 1f8352cd (4 files, 10 lines: sort buttons) and the gate-1 repairs (18 files: the web-search rule waits for an attempt on a given site's front page, not for success; the Artifacts Undo message and Select bar stand above the phone bar; model-list buttons at least 32 px; tests and pictures). QA read the source diff: nothing touches stored data. The old-data check was NOT repeated on this sha.

## Page level only (a browser pane on a server run from source, copies of the invented profile; never the packaged window)
Artifacts page (cards, star, delete + Undo, group delete leaving starred ones, versions, Select bar without stray text), live bunny (draws, follows the pointer, Settings switch makes her calm, clean console), formula drawn (dark theme), waiting line and Stop (before the first word and mid-reply), stopped-reply cards, pasted picture by a paste event, readable model names and raw-id search, key labels, folded steps, 360 px and light theme on the Artifacts page. Looked at on 3f46898c / 5dd96d3f / 7bc9f3a4, which have the same UI code as this sha apart from the files named above.

## Not checked by QA on this sha (source read only)
The dead-address web search, the phone-width Undo position, the phone-width model-list buttons, the one-sort-button-marked look. They go on the built-app list.

## NOT TRIED by anyone (so far)
Real Ctrl+V and spelling correction in the real window; real picture-making (seen only by Builder G in a real window); remembered model/check settings; saved tasks and the new-file trigger (moved to 0.1.27); the .env-link test (symlinks not allowed here); the Windows Sandbox update test; the full walk over every page, width and theme; real tool install and clone; a real offline model; the 1,000-chat scroll test; diagrams in replies (not in 0.1.26); a formula in the light theme; the packaged window for any of the above.

## Known limits (not stops)
Silent form submit, window.open and history.back inside html artifacts (by design); the context figure differs from 0.1.25; connections.json and usage-days.json drop unknown fields; going back to 0.1.25 shows a chat whose folder was removed as having no folder; at 360 px the star/trash buttons sit over the icon of "No picture yet" cards; a console line "An unknown error occurred when fetching the script." on every page load (source not found); the font boxes in Settings show empty when none was chosen (unchanged since 0.1.25).

## Next
Light check on the built app, from the unpacked folder, invented data, `--user-data-dir` and the data-folder setting both given; QA tells the Chief "about to start" first.

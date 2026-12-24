---
piece: release-0.1.22
role: qa
sha: 3c5f71f3
verdict: PASS
date: 2026-12-24
---

# QA sign-off: release 0.1.22

Signed at 3c5f71f3 (claude/release-0122-r1; against da6452bf only src/ui/chat.js and the e2e spec). Run on a clean `git archive` export of da6452bf, an invented profile, the offline stand-in model or a scripted model, never the owner's profile or installed copy. No real model, no hand-run app window. This replaces my FAIL at cbc9731f (bb1a01bd) and my PASS at da6452bf (a539d212, superseded: it missed the doubling below). The FAIL was for R1, now fixed; R7 and R8c are known limits by the Chief's word (notes 84612812), not blockers.

## Checked at 3c5f71f3 itself (own look at the screen, measured)

- **R1 both orders plus the plain answer (late.spec.js): PASS.** Card after and before the chat arrives: card visible and answerable, one user bubble, one step line; after the end and a reload 1 user and 2 assistant bubbles, identical. Plain: 1 bubble, 1 reply, same after reload.
- **The doubling found at da6452bf (twice2.spec.js): FIXED.** A message with two steps (list_files, then write_file with a card); the chat released while the card is pending and the first step saved. da6452bf showed the person's message twice, the list step twice and 3 assistant bubbles until the reply ended. 3c5f71f3: 1 user bubble, the list step once, 2 assistant bubbles, card answerable; end and reload: 1 user, 3 assistant, step once. 2 of 2 runs.
- **"go on" twice in a freshly opened, slow-loading chat (goon.spec.js): PASS.** Chat arrives before or after the model answers: the first answer stays (2 user, 2 assistant bubbles), the same at the end and after a reload; 4 messages saved. Same numbers on da6452bf.

## Checked at da6452bf (carried over to 3c5f71f3: not re-run, the diff is in openSession and tests only)

- **R1 an early message, both orders and the plain answer: PASS.** (late.spec.js / chk.spec.js) Chat arrives 300 ms after the send with the model answering at 1.7 s, and the model answering at once with the chat arriving 1.5 s later: the approval card is on screen (cards 1), the person's message once, the step line "Write note.txt"; Allow works and the work goes on (note.txt written). At the end and after a reload: 1 user bubble, 2 assistant (step and reply), the same both times, saved once. Plain answer, both orders: 1 bubble, 1 reply, same after reload, saved once. Mode: the early POST has no workMode and the chat stays Code (from the earlier run, unchanged). Not measured: live text streaming while a reply runs (the stand-in answers in one piece).
- **Settings during a run: PASS.** Opened and closed with the card on screen (card stays, one bubble); before the card comes (the card comes afterwards and is answered); with a reply running (shows once). A theme change made while the dialog was open (through the settings API, then close) shows at the close while the reply runs and stays at the end.
- **Page start, a message sent in the first moments, no chat in the address: PASS for plain text.** With the start requests (abilities, mcp, sessions, projects) held and the reply arriving 2.5 s after the send: on cbc9731f the screen has 0 bubbles and the stop button on at +1.5 s; on da6452bf the person's message and the reply are on screen together; one chat on the server with both messages. With the models request held nothing can be sent in either version ("Choose a model first."): not reachable.
- **Switch chats while the first is loading: PASS.** The other chat's title shows and nothing of the first. **Stop in the middle of a reply after a late chat: PASS** (stop button off, the write is declined, nothing written, same after reload).
- **R3 task list: PASS** (old and new input, same list and saved tasks, also after a reload). **R5 model menu: PASS** (stays open when the chat arrives). **A normal Code chat with a card and no delay: PASS** (workMode code, the card appears and is answered).

## Carried over from cbc9731f (not re-run at da6452bf or 3c5f71f3; the diff touches only src/ui/chat.js and a test)

R2 (an unfinished job is sent back; a finished one is not; w0123 harness 13/13), R4 (focus trap: 30 of 30 vs 23 of 30 on 8644d8b5), R6 ("Don't delete notes.md" on screen and by helper), R8a and R8b (hidden file content not used; "Don't change secret.md" refuses).

## Known limits, not blocking (the Chief's words, notes 84612812)

- R7 and the R6 chip: the "Not set: I can only protect files or folders you name" notice and the keep chip are on screen only until the reply ends and are not saved (0.1.23 list).
- R8c: the Folder map in the system prompt names a file hidden by a read-deny rule and counts it ("8 files in all"); the same on 8644d8b5; no content leaves; closing it needs the owner's go.

## Not covered (UNKNOWN)

A real model; the app window by hand; a card in the very first moments of a page start (a new chat has no folder, so none exists there); whether the text-size setting changes a bubble while a reply runs (the user bubble stayed 14px on cbc9731f and da6452bf alike, so no claim); R7 with a slow model; a chat saved by a real 0.1.21 install; the full gate (not mine).

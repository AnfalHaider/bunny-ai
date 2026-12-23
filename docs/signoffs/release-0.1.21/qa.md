---
piece: release-0.1.21
role: qa
sha: 8644d8b5
verdict: PASS
date: 2026-12-23
---

# QA sign-off: release 0.1.21

Signed at 8644d8b5 (claude/release-0121-v2). Everything below was run on an invented profile (`BUNNY_DATA_DIR` temp folder, `BUNNY_FAKE_UPSTREAM=1`, a scripted model), on clean `git archive` exports, never on the owner's profile or installed copy. The w0123 pass was run on 8644d8b5 itself (below); the other results are from earlier commits, named one by one, and what changed since is stated.

## What I checked, and at which commit

- **e2e/w0123-harness.mjs on 8644d8b5 itself (clean `git archive`, scripted model, invented profile, run after the full gate ended): 13/13 PASS.** N1 to N4, N5 to N9, N11, N12 and N10 pass, N10A (the known limit) prints what it sees and always passes. The 13/13 result below at a3f1d8d0 is the earlier run of the same script.
- **e2e/w0123-harness.mjs (the 0.1.21 pass, 13 rows: N1 to N12 and N10A) at a3f1d8d0: 13/13 PASS.** N2 passes in all three wordings, including the lab's 02d sentence; N11 and N12 (Security's rows) pass; N10A is the known limit and always passes. Earlier shas of the same pass: 3cd2ad29 7 of 10 (N1 and N2 failed there, as a trial should); b3983101 all ten; e6d32a67 9 of 10 (N2 wording 2 "nowhere"; N11, N12 failed); bb2e7371 12 of 13 (N2 wording 2 again). Not run on 0c1be46c (Chief's instruction).
- **What changed in src since a3f1d8d0:** `git diff a3f1d8d0 8644d8b5 -- src` is one line in src/server/app.js (the plan.md sentence of the system prompt, from 47b074b8: a plan the person approved in this chat is carried on; approval is judged from the chat). The w0123 pass was then run on 8644d8b5 (above): N5, the row that looks at that sentence, passes.
- **src unchanged from 47b074b8 to 8644d8b5:** `git diff --stat 47b074b8 8644d8b5 -- src` is empty. The diff from 47b074b8 is docs/images/keep-going.png, docs/releases/v0.1.21-notes.md, e2e/browser-lock.spec.js, e2e/helpers.js and e2e/ux-audit-0119.spec.js only. So the src that the two test runs below saw is the src that ships.
- **Test fix 1: browser-lock.spec.js "F-1 (the other side)"** (a95e0e6e, then 760c4453). a95e0e6e added the model filter the test never set: the single test failed 8 of 8 alone on 47b074b8 and on a6a84978 (0.1.20), and passed 8 of 8 with the line; the whole file 12 of 12. It was only one cause: in the gate it failed again, and 760c4453 added `openChatPage` (waits for `#input` to be focused, the last step of page start) for both F-1 tests. Proof on fb90d2f6 + fix: 10 of 10 single runs, 3 of 3 whole-file runs (12 each), 5 of 5 with GET /api/sessions/<id> and GET /api/models delayed 1.5 s. No timeout was raised.
- **Test fix 2: ux-audit-0119.spec.js "5 + 11" and "5: Settings"** (46b6a782, shared helper `dialogTrapped` in e2e/helpers.js: waits for `data-trapped="1"` on the backdrop before the first Tab). Cause proven: at the failing Tab the dialog was visible but not yet trapped (data-trapped absent, nothing inert), focus was on the only Close button, and the browser's own Tab left the page. Scratch copy of the test on e6ab5966: 10 of 30 failed; with the wait: 30 of 30 pass; the two changed tests --repeat-each=20: 40 of 40 pass. Opening the dialog after 3 s idle: 0 of 30 failed. Sweep of e2e/ for the same pattern: only these two tests have it.

## For 0.1.22 (found while checking, present in 0.1.20 too; none made worse by 0.1.21)

- **A message sent before the chat has loaded turns a Code chat into a Chat chat.** Measured with GET /api/sessions/<id> held: the page sends `workMode: "chat"` (chat.js:2839; `state.workMode` is still the default until `openSession` applies the chat's own mode, about line 3037), the server lets the request win (app.js:2777) and saves it (2780-2782). The message and a reply are saved, no card, no hang; the chat is now Chat mode with its folder kept. A normal send with no hold goes out as code and shows a card. In 0.1.20 the same, plus (one run) a second request and two identical saved replies.
- **The model menu is closed when the chat arrives.** `renderPicker` (chat.js:368) starts with `host.replaceChildren()` and is called again by `openSession` (3035/3036); a menu opened in between is deleted. Reproduced by holding the chat's GET: panel open, then count 0. Same in 0.1.20.
- **The focus trap takes a dialog one frame after it opens** (src/ui/focus-trap.js: MutationObserver, then requestAnimationFrame). In that frame a Tab leaves the dialog and nothing behind it is inert. A person cannot press that fast; a test can. Seen only right after page start; not shown to be impossible later.

## UNKNOWN (not covered)

- The full gate on 8644d8b5: not mine, and not claimed here. The Chief merges this sign-off only if it passes 13/13.
- A real model: every answer was scripted, so how a real model reads the limit cards, the plan wording and the end check is not measured here.
- The app window by hand and a Bunny restart (N10A: a summary before a tool call and again at the end is saved once but shown twice, a known limit); anything on the owner's profile.
- The w0123 pass on 47b074b8 alone: not run (it was run on a3f1d8d0 and on 8644d8b5; src is the same at 47b074b8 and 8644d8b5).

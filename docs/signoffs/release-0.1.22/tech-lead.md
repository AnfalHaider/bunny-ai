---
piece: release-0.1.22
role: tech-lead
sha: 3c5f71f3
verdict: PASS
date: 2026-12-24
---

Release 0.1.22 at 3c5f71f3 (branch claude/release-0122-r1). Supersedes my sign-off at cbc9731f.

What I checked myself
- git diff --stat cbc9731f..3c5f71f3: src/ui/chat.js (23 + 15 lines over two commits) and the e2e spec e2e/chat-arrives-0122.spec.js; no other file under src. Read as diffs.
- da6452bf: a chat that arrives while a reply streams: the late chat draws nothing if another chat was opened meanwhile; the live part (person's message, reply, steps, cards, plan) is moved after the redraw and keeps working (same nodes); only the last local user line and what follows it count; the Settings close and the page start do not repaint while a reply runs. I found one gap and sent it: the check "the server already holds the person's message" looked only at the last saved row, but the server logs reply steps at once, so a chat that arrived after the first step showed the person's message and the steps twice (display only; the end-of-reply refresh repaired it). QA measured it (2 of 2).
- 3c5f71f3 closes it: it looks for the last user row, requires equal words, and requires it was saved at or after the sending minus 2 seconds (the local line's id carries the sending time in ms, the saved row an ISO time); then only the rows before it are drawn, with the live nodes after. state.messages = those rows plus the live local lines, so later redraws are right. An older identical message ("go on" twice) is not mistaken for the held one (time check). No usable time or different words (trimmed text, attachment text, a phone's clock): the line may show twice; nothing is hidden. Not read in this change: the rest of 0.1.22 (earlier sign-offs stand: read gate at cbc9731f).

What I did not check
- I ran no tests, no e2e, no gate, no browser. QA measured the doubling and re-checks 3c5f71f3; I did not see that result.
- Not covered by this signature: the gate, the QA rows and the harm check; the harm check was on 1fb49fbd and I confirmed in code that the read gate gives the same behaviour without protect or hidden rules; this change is in the page only (src/ui/chat.js), not in anything the lab's runs exercise.
- A phone's clock that differs from the computer's by more than 2 seconds makes the line show twice (accepted by the Chief of Staff).

If the gate, the QA rows or the harm check change the code after 3c5f71f3, this signature is void and I am asked again.

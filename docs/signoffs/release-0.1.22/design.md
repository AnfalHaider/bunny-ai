---
piece: release-0.1.22
role: design
sha: 3c5f71f3
verdict: PASS
date: 2026-12-24
---

Read only, no screen run. Read git diff da6452bf..3c5f71f3: src/ui/chat.js openSession (+11 -4) and one e2e spec. Checked in the code: when the chat arrives late and the server already holds the person's message, its rows from that message on are left out and the live ones are drawn, so the message and the first steps show once; it counts as held only if the last user row has the same words and was saved at or after the sending (2 s allowed), so an older identical message such as go on twice is not hidden; with no usable time the line may show twice rather than hide an old answer. The order stays saved rows then live nodes. No new element, wording or style. Not seen on screen: all of it (no phone, dark or real-window check). Earlier 0.1.22 reads (keep-limit wording, focus trap, model menu, scroll to the end on arrival) stand.

---
piece: release-0.1.27
role: design
sha: dc536ed1e365f2fbc7c89a73a04070484765f90b
verdict: PASS
date: 2026-12-31
---

Design sign-off for release 0.1.27, signed at dc536ed1e365f2fbc7c89a73a04070484765f90b (date 2026-12-31).

What I saw (the real v0.1.27 page from source, an invented profile, 390 px wide, light and dark):
- The new notice line ("Not sent: ... Your message is back in the box." with the "Only the first 10 files..." addition), the notice for a card that could not be shown, and the connection lines. I put each text into the real notice element, the way the code sets it, in English, Spanish, French and Arabic (the last three forced for length only). Nothing is cut off; the longest (French, "Not sent" plus the files line) takes 7 to 8 lines and is fully readable; Arabic reads right to left correctly. Light and dark both fine.
- The notice is a red box fixed at the top, only half the screen wide, so on a phone it is tall and sits over the greeting. Readable, not pretty. Not new in 0.1.27.
- I timed the fade: a plain notice is cleared after 12 seconds.

What I only read (nothing run for these):
- The rest of the diff from 3b05b70a to dc536ed1 in src/ui (api.js, chat.js, i18n-agent.js) and the texts of the ten new send.* keys in four languages. I did not trigger each real case (a refused send, a lost connection, a card that cannot be shown), and I did not look at the "part of this reply could not be shown" toast.
- Bunny's code is English only for people today (owner's rule of 2026-11-24), so the Spanish, French and Arabic texts cannot be reached by a person; they were checked for length only.

Known fault, accepted by the Chief for 0.1.27 and to be repaired in 0.1.28: the notice for a card that could not be shown ("Bunny is asking something that could not be shown. Press Stop, then send your message again.") disappears after about 12 seconds, or on a click, while Bunny still waits for that answer without a limit. It comes back when the person sends something. The code comment says it stays; it does not. 0.1.26 showed no notice at all in this case, so nothing gets worse, and Stop stays on the page.

Nit for 0.1.28 (not a blocker): the "part of this reply could not be shown" sentence is long for the 6-second toast and would read better in the notice line.

Verdict: PASS, with the known fault above.

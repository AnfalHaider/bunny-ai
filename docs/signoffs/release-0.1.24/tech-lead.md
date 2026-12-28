---
piece: release-0.1.24
role: tech-lead
sha: 12351854d146cc31a6e99dd7fe6a1c2bdc1290bb
verdict: PASS
date: 2026-12-28
---

# Tech Lead evidence, 0.1.24 at 12351854 (covers e5c4006a..12351854)

Written 2026-12-28, after QA's second gate on 12351854.

## Code
Nothing found that stops the release.

- e5c4006a..83972f61: read before (the sign-off at 83972f61). Four faults from that review and one LOW menu fault were fixed and re-read.
- 83972f61..12351854: read in three parts (to 16b0f59b, to 99ebc146, to 12351854). One fault found (on a phone, Search everything > Archived chats showed nothing) and fixed in f352ff6a. One LOW stale line fixed in 94623635.
- 99ebc146..12351854: the new size observer only sets an attribute that styles an absolutely placed fade, so it cannot loop. New chats in the list are caught by the existing observer.
- Run by me in that range: node scripts/build-css.mjs --check at e21eb767 (the built CSS matched).

## Gate and tests (QA's runs, read by me, not run by me)
- docs/qa-keep/runs/0.1.24-12351854-run2/gate.txt: GATE PASSED 13/13; end-to-end 924 passed, 0 failed, 0 flaky, 3 skipped.
- First run, same sha: 12/13; 922 passed, 2 failed (one in banner-notice, one in browser-lock). The machine's network was disconnected from 18:10:19 to 18:12:32 during that run. The cause of the failures is not proven. The two files then passed 50 of 50 three times.
- The dependency audit passes with its three owner exceptions expired (2026-12-17) and no high finding to excuse.

## Not covered by this sign-off
QA's walks, the upgrade check and the packaged-app checks (QA signs those). Page looks, pictures, README and help wording.

## Left for 0.1.25 (all LOW)
1. An open, scrolled menu may jump to its top when popups are re-fitted.
2. At a chat's end, after content grows without a scroll, a change in box or window height moves the view to the end.
3. A card above the message box gets height 0 on a window under about 300 px high.
4. By reading only, not new: New chat or opening another chat during a reply leaves or ends the old reply.
5. After a server timeout of a card mid-reply, the card guard stays on until the reply ends.
6. The new follow-the-end rule waits on a side branch; test it on a page that has been in use.
7. Some other tests remove their temporary folder before closing the app; they can hang only if that removal fails.
8. Spec loose end: a half-finished folder copy can be run again, but the spec does not say how.
9. The spec for "what Free up space said stays with its chat" switches chats by reloading the page, so it would pass without the fix.
10. The drawer's fade can stay stale if a row grows without any row being added, until the next scroll or resize.
11. The walk scripts e2e/q2-controls.mjs and e2e/q2-make-inventory.mjs still name removed controls (not in the gate).

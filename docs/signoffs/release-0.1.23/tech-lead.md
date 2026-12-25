---
piece: release-0.1.23
role: tech-lead
sha: e5c4006a
verdict: PASS
date: 2026-12-25
---

Release 0.1.23 at e5c4006a. PASS, released BEFORE the look at the other subjects. The gate ran on bcf9b998, not on e5c4006a; I accept it for e5c4006a.

WHY THE GATE ON bcf9b998 STANDS
- e5c4006a is the merge of bcf9b998 into main at 7b38a931.
- git diff bcf9b998 e5c4006a: 11 files, all under docs: the 0.1.22 release record, its gate evidence, its notes and six sign-offs (added), and one role log (changed). Nothing outside docs, no picture changed.
- git diff 7b38a931 e5c4006a lists none of those 11, so they are as on main.
- Re-checked on e5c4006a: memory check OK; no secret pattern or conflict marker in docs/releases or docs/signoffs/release-0.1.22.

THE GATE (read from docs/releases/evidence/2026-12-26-v0-1-23-gate.txt on rel-0123-c)
- bcf9b998, 13/13 checks passed; end-to-end 769 passed, 0 failed, 0 flaky, 3 skipped. This was the fourth full run and meets the condition of my signature at bcf9b998.
- Earlier runs did not pass and are not added in: run 1 (2345128b) 18 end-to-end tests, nine of them passed later with the cause not found; run 2 (9b95849e) one unit test with a one-second wall-clock limit, under load; run 3 (bcf9b998) one end-to-end test (settings-moves.spec.js:161), passed alone afterwards as reported by the Chief of Staff.

THE MISSING LOOK
- The no-harm look (scoring method 4a) has not been run and the hidden tests have not been run. Releasing first is the owner's decision as relayed by the Chief of Staff; I cannot verify it. My other conditions on the release record from bcf9b998 stay: the owner's release words with date and time, that the owner was told it goes out without the look, and the lab file path.

WHAT I DID NOT DO
- I ran no unit test, end-to-end test, gate or browser. Code findings are those of my signature at bcf9b998.

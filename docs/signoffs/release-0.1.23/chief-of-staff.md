---
piece: release-0.1.23
role: chief-of-staff
sha: e5c4006a
verdict: PASS
date: 2026-12-26
---

Gate 13/13 at bcf9b998, clean worktree, 2026-12-26 12:37 to 1:04 AM (docs/releases/evidence/2026-12-26-v0-1-23-gate.txt): unit tests pass, end-to-end 769 passed, 0 failed, 0 flaky, 3 skipped. Three earlier full runs on 2026-12-25 each ended 12/13, with different failures; the release record names them all, including nine whose cause was not found. Tech Lead, Security, Librarian, Design and QA PASS at e5c4006a; each branch adds only its own file. e5c4006a joins bcf9b998 with main (7b38a931); against bcf9b998 it adds only documents of the 0.1.22 release, so the gate was not run again on it. No HIGH piece (Security). Measured gain on coordinating work, 117 runs on each side: 4.8 to 6.7 of 10, difference 1.93, standard error 0.48; src is identical to the measured version 2f034839. Released before the check of the other subjects, on the owner's word; the owner was told so and could say "hold". Not checked: other subjects against 0.1.22, the hidden tests, larger models, a real model on screen, the update on a real installed copy.

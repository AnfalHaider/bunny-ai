---
piece: release-0.1.22
role: chief-of-staff
sha: 3c5f71f3
verdict: PASS
date: 2026-12-24
---

Gate 13/13 at 3c5f71f3, clean worktree, 2026-12-24 6:52 to 7:17 AM (docs/releases/evidence/2026-12-24-v0-1-22-gate.txt): unit tests pass, end-to-end 767 passed, 0 failed, 0 flaky, 3 skipped. QA, Tech Lead, Security, Design and Librarian PASS at 3c5f71f3; each branch adds only its own file. I read the diffs 1fb49fbd..cbc9731f and cbc9731f..3c5f71f3. Harm check on 1fb49fbd (33 tests, one run each, against three round runs on ca41ccc5): mean change +0.22 of 10, error 0.32, no subject down 2.0: no large harm seen, not proof of a better score; later commits change the read gate (no effect without hidden files), the page and tests. HIGH pieces with the owner's own go: the delete, rename and move limit; the two hidden-file gaps from 0.1.21. Known limits are in the notes, among them a hidden file's name in the overview of the folder (also in 0.1.21) and limit notes not kept with the chat. Not checked: a real model on screen, the update on a real installed copy.

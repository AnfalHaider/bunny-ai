---
piece: release-0.1.25
role: chief-of-staff
sha: 8d3b35336577b60f70bc0b250c88315c5507535e
verdict: PASS
date: 2026-12-29
---

Read by me: the gate output on 8d3b3533 (GATE PASSED 13/13 on the first run; end-to-end 924 passed, 0 failed, 3 skipped; docs/releases/evidence/2026-12-29-v0-1-25-gate.txt); the changes 7f587c76..8d3b3533, not the code before them line by line; the log of QA's real start of an offline model on 8d3b3533 with its tools off (both messages answered); the six other sign-offs (security, tech-lead, builder, librarian, design, qa), each PASS at 8d3b3533 and each branch adding only its own file. Checked by command: the release branch differs from 8d3b3533 only under docs/; version 0.1.25; origin/main b9888836 is contained; no commit credits a tool.

Left out on purpose: both Inkling 2 Mini entries of the offline models list. A test that had failed once was repeated five times under a rule set beforehand, and one repeat missed.

Known fault, accepted by me and written in the release notes: with tools switched on for a file of one's own, the first message can end with an error after 5 minutes when the model is slow to read. Tools on such a file are off until the person switches them on; the next message is answered; nothing is lost. It is the first item of the next build.

README, one sentence more generous than the code: with no internet, Bunny tries only the first offline model it finds, not every one it could reach. The release notes say it correctly.

Not verified when this was written: the packaged app. It is built after the push and has to be checked before publishing. The rest is in qa.md under NOT TESTED.

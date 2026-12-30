---
piece: release-0.1.26
role: chief-of-staff
sha: 3e60728477c1790510cdc5b3ebb8656f787e1dab
verdict: PASS
date: 2026-12-30
---

Read by me: the whole output of the full gate on 3e607284 (GATE PASSED 13/13, one run; end-to-end 1014 passed, 0 failed, 3 skipped; docs/releases/evidence/2026-12-31-v0-1-26-gate.txt); the changes 1f8352cd..3e607284; the three help pictures drawn again; the six other sign-offs (security, tech-lead, builder, librarian, design, qa), each PASS at 3e607284. Not read by me line by line: the code before 1f8352cd.

Checked by command: 3e607284 is three commits on 0.1.25 (cead670e), carries exactly the reviewed repairs, README and release notes say 0.1.26, and no commit credits a tool.

The first full gate, on 1f8352cd, failed (3 unit tests, 20 page tests). Two were faults in Bunny and are repaired: an address that could not be opened blocked web search for the rest of the chat, and on a phone the Undo message of the Artifacts page lay under the bottom bar. The others were tests and pictures that had not followed approved changes; each was read against the change it follows.

This was a light check, as the owner approved it. The detailed walk over every page, width and theme, the update test in a clean Windows and the speed of SSD streaming (an experimental setting, off by default) are left for 0.1.27.

Not verified when this was written: the packaged app. It is built after the push and has to be checked before publishing. The rest is in qa.md under NOT TRIED.

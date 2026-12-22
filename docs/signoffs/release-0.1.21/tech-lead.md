---
piece: release-0.1.21
role: tech-lead
sha: 3925cd57
verdict: PASS
date: 2026-12-22
---

Read-only review of d758d113..3925cd57; the gate runs on this sha after the lab and is pending, not run by me. b997110f is the merge of harness 0223ca2b and L6 9c4cabf4, both passed by me (round 2 at e212779c, N3 cap 0223ca2b; L6 at c97a499e, c3fdd31c, 9c4cabf4); its only differences from git's own merge are the app.js import conflict kept from both sides and two append_file-under-limit tests; WRITE_TOOLS includes append_file. d758d113 is the version bump only. 1f2f4f5f..1bdfafd5: repeatedText.js is byte-identical to d758d113 (the summary trimming lost real text for a reply about two parts and a report per project, so it was taken out); askGate.js counts only a real short not-sure answer as asked (a skipped card, a closed window or an empty answer count 0); checklist.js drops only a trailing ', and when/once/if/after/until ...' from a step ('deploy when the build is green' keeps its condition). fix-0121-summary, limits-else-0121 and limits-card-0121: 47/47 on 3925cd57. Release notes checked against the code: every claim matches, and the known limits (a repeated summary; 'the .env file' protecting everything) are true of this sha. Carry-overs for 0.1.22: the window branch, the file-word fix 95a97ca3 (passed), stopping a second summary at its cause, and a Stop from a paired device leaving the limit card up (nothing opens without the window).

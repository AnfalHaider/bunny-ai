---
piece: release-0.1.28
role: chief-of-staff
sha: caa1bf0fb09b84cf27043f19b61c3c8b656b0395
verdict: PASS
date: 2027-01-01
---

Chief of Staff, for 0.1.28.

Scope: the first group of the 0.1.27 list, as announced to the owner. The HIGH part is how Bunny's own files are saved and restored (settings, hooks, connections, own providers). Owner's go, typed in the Chief of Staff's chat on 2026-12-31: "Yes, build 0.1.28" (question: "Shall we build the first group as 0.1.28, including the change to a protection?").

Look: three "Approve as drawn" on 2026-12-31. Not drawn beforehand: the bar "Bunny is back. Load the page again"; the owner has had its pictures and has given no opinion yet.

Checked by me:
- The full run on c5b17291, started by me: 13 of 13. Page tests 1089 passed, 0 failed, 0 flaky, 3 skipped. Five runs before it failed; they are in the evidence file with what is shown and what is only likely. No time limit was changed and no test was skipped to get the pass.
- App code unchanged since 296bb61b; after c5b17291 only documents changed.
- The three test repairs, read line by line.
- The sign-offs of Security, Tech Lead, Builder, Librarian, Design and QA, read in full: all PASS on caa1bf0f.

Not tested by anyone: a browser or phone page after a restart of the finished app with a new access token; a damaged local-places.json on screen; a real full disk; a real paired phone; the update install; the detailed checks put off from 0.1.26.
Not proven: the single failures of the send-stop-card test and of the "/new while Bunny cannot be reached" test; what holds program starts on the test PC.
Known limits for users are in the release notes.

This is a sign-off, not the release word. The owner has not given the release word for 0.1.28.

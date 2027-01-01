---
piece: release-0.1.28
role: tech-lead
sha: caa1bf0fb09b84cf27043f19b61c3c8b656b0395
verdict: PASS
date: 2027-01-01
---

## Reviewed, by reading
Nothing found that stops the release.
- The 0.1.28 changes as they came in: long-chat speed, the gate's kept output, chats that cannot be saved, unsent words and waiting files after "Bunny is not running", and the phone layout. Faults found were sent back and read again.
- After the last app change only tests and documents changed (`git diff --stat 296bb61b caa1bf0f -- src electron package.json package-lock.json`: empty). Read: the test repairs (76369928, 7f29c1d5, 010fd1d3, c5b17291), the README line, the notes and the gate evidence file. c5b17291 adds waits or replaces fixed sleeps; I found no check removed, skip added or time limit changed.

## Gate figures
13 of 13 on c5b17291, 2027-01-01, 10:04:56 to 10:40:50. Page tests: 1089 passed, 0 failed, 0 flaky, 3 skipped. Unit tests passed; the count in the output (232) is the guard and kit group only. 1 of 564 sampled program starts was held. Run by the Chief of Staff; I read the raw output. Only documents changed after it. Five earlier runs failed; the evidence file summarises them.

## Not proven
- Two test faults were shown by Builder F with forced timing: a clean-up that left a test file never ending (010fd1d3), and Enter pressed before a picked file was read (c5b17291). That each happened in the failed run is most likely only.
- Why program starts are at times held for about half a second. Runs 2 and 3 have no speed record.
- A send-stop-card test and a "/new while Bunny cannot be reached" test each failed once earlier; the likely causes were not shown to be those failures.

## Not tested by me
No 0.1.28 change tried by hand, on a phone or in a packaged app. Not every line of the tests was read.

## Known faults, not repaired
- Enter or Send while a picked file is still being read sends the words without it (in notes; repair 0.1.29).
- Retry pressed just as Bunny cannot be reached removes the old answer (in notes).
- An unsent file is lost when the page is reloaded, closed, or another chat is opened (in notes).
- After Bunny restarts, another device signs in again and its unsent words are lost (in notes).
- When Bunny moves a request to a new chat, a file attached meanwhile can go with it and typed words are lost (in notes; repair 0.1.29).
- In a very low window the model list can be too small to pick from (in notes).
- Three dependency audit exceptions expired on 2026-12-17; removing them needs the owner's word.

---
piece: release-0.1.28
role: builder
sha: caa1bf0fb09b84cf27043f19b61c3c8b656b0395
verdict: PASS
date: 2027-01-01
---

Builders D, F and G, signed by F.

Built: a chat that cannot be saved keeps its words and still gets its reply (D); refused files and unsent words are kept, long chats open faster, the model has its own row on a phone (F); the approved phone pages, README wording and tool tests (G).

Checked by F at signing: `git diff --stat c5b17291 caa1bf0f` shows two documents only; `git diff --stat 296bb61b caa1bf0f -- src electron package.json package-lock.json` is empty.

Builders' own runs, on earlier commits: F, full page run on 296bb61b, 570 tests, 568 passed, 1 failed (a test fault, repaired), 1 skipped. D, related unit and page files on D's commits, final runs passed. G, own page files on f2dfa0da 16/16; 78 of 81 nearby (see Open).

Test repairs after gate failures, tests only: 7f29c1d5 (fixed wait; old 6/6 failed with the chat held, new 60/60), 010fd1d3 (unit run never ended; old 5/5 hung with a file held, new 5/5 ended; 155/155), c5b17291 (file sent before it was read; 5/5 failed with the read held; in that commit only this wait was forced). Doubtful waits left unchanged go to 0.1.29.

Gate, as reported by the Chief of Staff and not run by a builder: earlier runs failed; run 6 on c5b17291 passed 13 of 13, page tests 1089 passed, 0 failed.

Open: send-stop-card and "/new while Bunny cannot be reached" each failed once, causes not proven. Three rewind tests fail after design-pass2-0119, pass alone, and did so before 0.1.28. An attached file goes along when a request moves to a new chat (old, also in 0.1.27, named in the notes). Enter before a large file is read sends without it (by reading; 0.1.29).

Not done: D's quit saving not tried in the real app; no real non-English Windows. The release notes were not read by the builder.

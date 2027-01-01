---
piece: release-0.1.28
role: qa
sha: caa1bf0fb09b84cf27043f19b61c3c8b656b0395
verdict: PASS
date: 2027-01-01
---

QA sign-off for release 0.1.28, commit caa1bf0fb09b84cf27043f19b61c3c8b656b0395. Verdict PASS, with the limits below stated openly.

## What was checked, and on which package

- The app code of this commit is identical to the code in the test package I tested (commit 79f14089). Checked with `git diff --stat 79f14089 caa1bf0fb09b84cf27043f19b61c3c8b656b0395 -- src electron package.json package-lock.json`: empty. The later commits are documents and notes.
- The packaged Windows app from that test package (version 0.1.28, file hash checked before the run) was run in its own window, with invented data only, a separate data folder and a separate user-data folder, and a stand-in for the providers. Nothing touched a real profile, real keys or an installed copy.
- The same code was also run without the window (the local server, and a headless page), on the same invented data.
- I ran no test on caa1bf0f itself.

## The full gate (not run by QA)

Run 6 of the full gate passed 13 of 13. It was started by the Chief of Staff, not by QA. The evidence file is docs/releases/evidence/2027-01-01-v0-1-28-gate.txt. I did not read the gate output; this line only repeats what the Chief of Staff reported.

## Passed, in the packaged window

- **C4w**: first start of the packaged app on an older profile. All 200 chats are still there, nothing was removed, no "unreadable" copy was made, no notice shown.
- **copy.failing**: a damaged hooks file while the folder refuses new files, so the safety copy cannot be made. No copy was made; the window asks a second time ("could not be kept"); "Keep" leaves the file untouched; "Go on anyway" writes a new one. The same buttons over plain HTTP with the page's token are refused (403, window only).
- **C3**: the card with "Show the folder" appears in the window, and not in a plain browser. The click was recorded by a stand-in; no folder was opened.
- **Band, eight cases**: a damaged settings, hooks, connections or own-providers file, each once with and once without a last good copy. The band names the file, has no close button, offers "Restore last good copy" (only when one exists) and "Start fresh"; "Start fresh" asks a second time; Cancel leaves the file; Restore gives back the good copy; Start fresh writes a new file and keeps the old one as a copy. The band goes away afterwards.

## Passed, in the server and headless page runs (0.1.28)

- **C1**: saving an answer while the chat file is held (read-only). One line "not saved" shown once, one request, one model, no red error; once the file is free all four messages are there in order, and the same after a restart.
- **C1s**: the same with real steps (write a file, run a command). Each step ran once, the provider was asked three times with one model, the line was shown once, both steps are in the chat file; tried with the file held before the first reply and between the two steps.
- **C2**: a deleted chat is gone at once and after a restart.
- **C4**: an older profile loads without losing or setting aside anything.
- **Held files**: all six kinds of file held by another program (access refused or busy): nothing renamed, retried, cleared by itself.
- **Damaged files, stores in groups**: the four guarded files (D1 half a file, D2 empty, D3 garbage, D4 wrong shape) stay in place, are copied once, and the band appears; writes are refused until the person chooses. Ordinary stores set a damaged file aside, tell the person once, keep the newest copies, and go on; lists keep their sound entries.
- **D5 (a key with the wrong type) for the settings that protect the person** (permission rules, confine-commands, helpers switch, default permission mode): all four keep the file unchanged, copy it once, show the band, and refuse changes to settings.
- **C5**: the unsent-words bar at 1280 and 390 px, and the unsent words of two chats across a real stop and start of the server on the same port with the same access token.
- **Page contrast (0.1.28 against 0.1.27)**: with Best pick on, steps ran once each and no second request went out in either version; 0.1.28 shows the line once and no red error, 0.1.27 shows no line and a red error. The release-note claim "your message went to other models too" was NOT shown on 0.1.27 in this run (it is out of the notes).
- **Smoke run** of the server driver on 0.1.28: 15 passed, 0 failed, 1 void (driver).

## Findings

- The recovery band is on Bunny's main page only. A phone or browser page opened directly (Models, Schedules, Settings and so on) has none; inside Bunny's window those pages open within the main page, so the band is there. Judged no blocker by the Chief of Staff; planned for 0.1.29.
- New known limit reported by others (not tested by QA): pressing Enter or Send before a large picked file has been read sends the words without it (0.1.27 the same).

## NOT TESTED

- A browser or phone page after a restart of the finished app, with its new access token. The same case with an unchanged token passes at 1280 and 390 px.
- A damaged local-places file shown on screen in the finished app. It has a unit test at the store (test/local-places-damaged.test.js, 6 of 6, by Builder D, which I did not run).
- A real full disk.
- A real paired phone.
- The update install.
- C1w (the C1 case in the packaged window) and C1sw (C1s in the packaged window): not tested there. The cover is the server and page runs above.
- The detailed checks still owed from 0.1.26.
- The real "Show the folder" opening a folder (only the click was recorded).

## Open or limited

- D5 (wrong-typed key) for lists and the ordinary stores: not required in this release; stricter checks are planned for 0.1.29. In my runs those files were not rewritten and nothing was lost.
- BOM (a byte-order mark at the start of a file) was judged by a person: "treated as damaged" (file kept, one copy, band shown, nothing lost). It has no automatic verdict.
- The page-contrast run is limited: only one stand-in model could do code work, and the other candidates were built-in offline models whose answers do not show in the stand-in's log.

## Faults of my own test driver (corrected or left out, none of them Bunny)

- The first C5 check read the wrong place and used an old stand-in address.
- An example key (the provider id) used as a D5 case is not a protective settings key.
- C4w read the notices answer in the wrong shape at first (0 notices when read correctly).
- The window bridge sent routes that are not window-only through the window-only channel.
- The first C1w run did not switch Best pick on in the window, so no message was sent.
- Local-places cases were run with the fake upstream, where that store is never read.
- C1sw cannot set the work folder without the native folder picker, which I did not use, so the steps were denied.

Nothing was pushed by QA. No real profile, key or picture was used.

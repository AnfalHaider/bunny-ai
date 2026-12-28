---
piece: release-0.1.24
role: builder
sha: 12351854d146cc31a6e99dd7fe6a1c2bdc1290bb
verdict: PASS
date: 2026-12-28
---

# Builder sign-off, release 0.1.24, third note (99ebc146..12351854)

Verdict: PASS. Written by Builder D. It adds to the second note (83972f61..99ebc146, f6e5c8ad) and the first (up to 83972f61), and changes nothing in them. Evidence is what I ran on an invented profile (BUNNY_DATA_DIR in a temp folder, BUNNY_FAKE_UPSTREAM=1). QA's full gate on 12351854 passed 13 of 13 (second run; e2e 924 passed, 0 failed); I did not run the gate.

## What changed since 99ebc146 (8 commits, 12351854 is the tip)

- **a5e23bca (before 99ebc146) is the one the gate on it was about.** After it: the gate on 99ebc146 failed one unit test and four e2e specs (see below).
- **5c64570e + b8330f21 (app, CSS):** a short window (height up to 420 px, a phone with the keyboard open): the greeting is 20 px, keeps three lines, long words may break; the full text stays in its label. Cause of the phone-composer failure at 390x330 (bottom edge 334.39 against 330.5, every time, also after fonts and 5 s of polling): in all four failures the greeting was "Hey Bartholomew-Alexander, what are we burrowing into today?"; its long word is one unbreakable unit wider than the room the greeting has at 390 px, so it wrapped to about five lines. By reading, not seen as a measurement of lines.
- **b192da2a (app, one line):** boot() sets `html[data-started=1]` as its last step. page-fault-b-0122 waited for the composer's focus as its sign that the page had started; that is the very theft a5e23bca removed. It waits for the marker now and also checks the menu stays open and keeps the focus.
- **12351854 (app):** the drawer's "more below" mark (`data-scrolls`) was only read again on scroll, window resize and sidebar changes; a ResizeObserver on the sidebar and its list now calls the same update. Found as layout-fit.spec.js:220 failing about half the time alone (QA: 3 of 6 on 99ebc146, 2 of 6 on 870d6c4c).
- **Specs:** phone-composer, layout-fit and phone-qa fix the longest greeting (and phone-composer and phone-qa a long name) instead of a chance one; the polling and the font guess in phone-composer are gone. Four pictures of the longest greeting (390x330 and 640x360, light and dark; invented profile) in docs/design/review-redesign/built/.

## Proofs

- **Drawer mark, the app was wrong (proven):** timeline on the old fit-popups.js, 5 runs: 360 px wide, 30 chats, drawer opened, mark and heights read every 250 ms for 3 s: `data-scrolls` unset in all 5 for the whole 3 s while the sidebar overflowed all the time (scrollHeight 1540, clientHeight 780). With the fix: the drawer test 8x repeated, light and dark: 16 of 16; ten separate runs alone: 10 of 10 (2 passed each); layout-fit, phone-qa, phone-composer, tight-rows, design-pass2-0119: 128 passed.
- **Greeting layout, spec fails without the fix (proven):** phone-composer with the old app.css: 2 of 57 failed; with the fix: passed. After the 3-line change: phone-composer, layout-fit, phone-qa, pictures, page-fault-b, boot-focus: 119 passed in a group; 4 failed: 2 drawer test (fixed in 12351854), 2 pictures (the pictures spec alone: 23 of 23; they fail only in a group run on a busy PC, the known 60 s budget, on the 0.1.25 list).
- **Menu keeps the focus while the page starts (proven, earlier):** the throttled run of w4-13 reproduced the fault 2 of 20; boot-focus.spec.js fails without a5e23bca and passes with it.
- **Wider run on 2e20c969:** 33 specs that open the model menu, plus model-chip, send-stop-card, lt2-credits, browser-lock, ux-audit-0119 and -b, app, shell-ui, pictures: 331 passed, 1 skipped, 2 failed (the drawer test, then unexplained, now fixed).

## Not proven, not run

- piece-e-0120.test.js "process_input W2/W4", failed once in the gate on 99ebc146 (unit step). I read it: the error line shown ("asked: Build tool my_q2_tool") belongs to another test (a todo test, Q2-26); the real message was not kept. QA ran the file 3 of 3 alone and 10 of 10 under load: passed. No file in the secret-hiding path changed in 83972f61..12351854. My guess (a slow start of the second program under a 900 s parallel unit step) is a guess; the secret was never shown to be at risk. No change made.
- Whether 0.1.23 had the greeting overflow: unknown (it had no short-height greeting rule and another layout).
- The first-gate causes q2-audit "Unexpected end of JSON input" and the d2-panes row: still not seen; the stand-in now names a request it cannot read, d2-panes chooses by name. The gate on 12351854 passed them.
- I did not run: the gate, the unit tests on 12351854, a real desktop window (Electron), widths other than the ones named, keyboard-only and reduced-motion checks for the changed parts.

## For 0.1.25

The menu's order can change right after it opens; renderPicker should update its button in place; the gate's "what failed" list pairs a todo test's error with the failed test (QA's note); the pictures spec's 60 s budget; layout-fit and phone-qa greeting pins are in; dead listeners and dead project-block CSS, as in the second note.

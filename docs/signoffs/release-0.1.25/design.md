---
piece: release-0.1.25
role: design
sha: 8d3b35336577b60f70bc0b250c88315c5507535e
verdict: PASS
date: 2026-12-29
---

# Design sign-off, release 0.1.25 (Local models), final sha 8d3b35336577b60f70bc0b250c88315c5507535e

Verdict: PASS. Design, 2026-12-29.

What I looked at, on screen, at 3a42312b (src/ui exported from that commit, drawn by a stand-in page with invented data that loads the built src/ui files; no real profile, no app window, no contact with Hugging Face):
- Memory and performance: graphics card first, then memory, then the SSD row switched off with "Coming in the next update"; light desktop, as built.
- The models list: ready, fits, tight, uncensored tag, downloading, paused, too big.
- Search: the box and its line, a result, the search warning card (title and three points), and the uncensored result row.
- The listed-model warning card (third-party, uncensored wording).
- Tool check on a searched file: running (12 of 31, bar, Cancel), passed ("can still be fooled"), chat only with the reason, took too long, cancelled, not checked yet; a damaged file of the person's own.
- Light and dark at desktop width (900); dark and light at phone width (390), with a script check for sideways overflow in both themes: none.
- The two fixes I asked for (bullet marks, gap and text size in both warning cards; the full stop in the fit line) are in and right.

Between 3a42312b and 8d3b3533 only README.md, one e2e test, package.json and package-lock.json changed (git diff, checked); nothing a person sees.

What I did not see:
- The cut-off reply (chat screen). QA's test covers it.
- The warning card in the running app. My pages used stand-in data, and with the Inkling entries out no listed model has a warning.
- The running app at all for this release: every picture above is the built source drawn on invented data, not the live window.

Known and not blocking (next-build list): the "Where Bunny saves models" row is cramped; the Hugging Face group is not tinted and dashed as drawn; "Other sizes" has no plain size words; no "Recommended for this PC" tag, no "Made from" line and no uncensored list rows in this release; on a phone only the "Bunny local" row shows, not the list and its line.

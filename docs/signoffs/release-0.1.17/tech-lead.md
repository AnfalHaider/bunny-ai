---
piece: release-0.1.17
role: tech-lead
sha: 9ecc2561
verdict: PASS
date: 2026-12-20
---

Read-only review of origin/main..9ecc2561 (1b17b60c gated 13/13 per the Chief of Staff, plus one README line); gate not re-run by me. Resilience A1/A2/A4/N1/N2 read and passed at 75f345e4, d69c0c1b, 7336088a: a retry repeats only the provider request, tools run after a round completes, so no tool runs twice. Guards wave 1 (owner's go 'Yes, in that order', 2026-12-09, guards spec): W1 judge block list; W2 scheduled runs never wait for a card and skip always-asking tools, one run per schedule; W3 stop route, delete stops helpers, programs and terminals; W4 one window-only list in src/shared, identical to the old server list, served at one exact path, real-window walk in the gate; W5 Smart without git and the model-folder lock and removable-drive refusal removed as specified (Security's review is theirs). Dependency overrides cross-spawn 7.1.2 and tar 8.1.9, dev-only, lock unchanged. LA-3 replaceIn: one split, same result. LOW carry-overs: page strips ?query before the window-only check and main does not (fails closed); a Stop through the new route during a retry wait records the provider error rather than a stop.

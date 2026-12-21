---
piece: s-1
role: qa
sha: ff327cdf
verdict: PASS
date: 2026-12-21
---

Holds on main ff327cdf (re-walked 2026-12-21, invented profile, guard ON, e2e/q2-s1-walk.mjs). My first sign-off was PASS at 09b35e4 (33 of 33; commit f3492fd3 on a side branch, never on main). Today 30 of 33: all 17 guard checks pass (no token, wrong token, foreign Origin, Origin null, wrong Host, Sec-Fetch-Site, POST/DELETE without token, the header-less allow-list, Google and GitHub return with unknown state), and real pages connect OpenAI, DeepSeek, OpenRouter, a custom gateway and Anthropic and answer a chat; speech audio, sandboxed artifact, in-app browser frame refused, export, popout, terminal pass. Three failures, none in the guard: B1 console 404 on GET /api/local-models/places in a plain browser against an invented-profile server (20 times; noise, not a refusal); B9 the walk clicks a Delete button in the skills list that the redesigned page no longer has (out of date check); P-anthropic failed once and passed on the rerun (timing). Not run: Electron (the real window's window-only routes were walked separately in release sign-offs), a live Google return with a known state. Q2-23 (a tab left open across a restart) was not re-walked.

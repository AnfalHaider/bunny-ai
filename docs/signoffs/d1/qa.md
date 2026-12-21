---
piece: d1
role: qa
sha: ff327cdf
verdict: PASS
date: 2026-12-21
---

Holds on main ff327cdf (re-walked 2026-12-21, invented profile, e2e/q2-d1-walk.mjs, desktop and phone, light and dark): 18 of 24. My first d1 sign-off was FAIL at 2cfeec5 (Q2-28, phone Settings pills one at a time; commit 0ce54135, side branch). All five things D1 asked for pass in all four combinations: the Add a provider button on the empty greeting, the custom provider form before Popular providers, Automation buttons full width on the phone and keeping their size on the desktop, the Settings sections reachable, and the purple bunny from the accent tokens, normal and grumpy. The 6 failures are not defects: the two phone S rows check for a one-row pill strip, which was replaced by a drill-down list (Search box, one row per section, chevrons; screenshot C:/bunny-pictures/out/qa21/d1/d1-phone-light-settings.png) so Q2-28 is gone by design; the four E rows fail on the console 404 of GET /api/local-models/places in a plain browser against an invented-profile server (not a D1 matter). The browser run is mine and is evidenced here. Not run: the real Electron window for these screens.

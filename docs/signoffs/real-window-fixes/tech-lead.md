---
piece: real-window-fixes
role: tech-lead
sha: 618536bd
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at 4c2ff234 (11445a50) and my CHANGES at 876bae10. 4c2ff234..876bae10: GET /api/local-models/places answers 200 {available:false} only when the stand-in has no placesView (writes and sub-paths still 404; windowOnly first); local-places.js treats a view without download as none; e2e catches a places 404 or console error; q2-d1-walk checks the phone Settings drill-down. 876bae10..618536bd fixes my L1: in q2-s1-walk B9 the comment is on its own line, so the wait, the no-403 check and the return run again; Delete's confirm is handled whether native or in-page. The dialog fix itself is as in 11445a50. Tests not run by Tech Lead.

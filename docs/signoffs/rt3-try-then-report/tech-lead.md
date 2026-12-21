---
piece: rt3-try-then-report
role: tech-lead
sha: bf05be47
verdict: PASS
date: 2026-12-21
---

Supersedes my CHANGES on 78dd73e5. Diff review of 78dd73e5..bf05be47 (tests not re-run by Tech Lead). MEDIUM closed: WALL_ROUTE_RULE (Security's F1 sentence: no other address of that site for the same content after a CAPTCHA, bot check or sign-in; other sources fine; other addresses fine after an error, empty page or a page that won't load) is in TRY_FIRST_RULES, the nudge and the README, so it agrees with LT-3's wallMessage. LOWs closed: failed steps are counted in logStep (every main-reply step; logStep has no caller before failedSteps is declared, and hook steps bypass it, so no TDZ) and the browser panel carries the stop note; asksForPastedData now needs paste/copy or a data noun (comments, text, export...), so 'Could you share the error message?' and 'You can share this report' no longer match; the README says Bunny is told to stop at 12. Nit: the logStep comment says helpers count, but the !scope guard leaves helper steps out (fine as behaviour). The nudge still fires at most once per reply and stays general. No conflict with rt3-credit-fallback (checked at 78dd73e5).

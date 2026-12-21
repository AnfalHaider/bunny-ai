---
piece: rt3-try-then-report
role: security
sha: 78dd73e5
verdict: FAIL
date: 2026-12-21
---

MEDIUM. Code controls unchanged and tests pass, but the new mobile/basic/embed route can be read as a way round a CAPTCHA or bot check, since the walls do not stop a different address. Add the one sentence and a test given in the review note

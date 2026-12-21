---
piece: integration-0119
role: security
sha: d7db4e7a
verdict: FAIL
date: 2026-12-21
---

F1: lastTopic is not cleared by reset(), so a bare question in a new bar session searches an earlier closed session's words. Fix: lastTopic = '' in reset() plus a test. The rest holds. 13/13

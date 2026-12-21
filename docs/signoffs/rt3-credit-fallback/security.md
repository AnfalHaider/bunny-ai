---
piece: rt3-credit-fallback
role: security
sha: f86849bb
verdict: PASS
date: 2026-12-21
---

Supersedes db285c96: the two new log lines hold only provider ids and numbers (Number and Boolean on request values), with no key, header, prompt, reply or error text; the e2e count matches the single smaller-room retry. 8/8

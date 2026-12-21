---
piece: signin-once
role: security
sha: 7985ccf8
verdict: PASS
date: 2026-12-21
---

Supersedes e8682206. F1 fixed: a None+Secure session cookie is kept only when a top-level host domain-matches the cookie; partitioned never; no site guess, so a miss means not kept. 22/22

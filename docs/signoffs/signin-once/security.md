---
piece: signin-once
role: security
sha: e8682206
verdict: FAIL
date: 2026-12-21
---

Supersedes 14ef477b. F1: the guessed-site check over-matches under shared-host suffixes (github.io and similar), so a third party's partitioned cookie can be re-set unpartitioned (scope widened). Gate on the cookie domain-matching a top-level host instead. 22/22

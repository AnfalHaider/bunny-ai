---
piece: rt3-credit-fallback
role: tech-lead
sha: db285c96
verdict: PASS
date: 2026-12-21
---

Diff review of 38022af0..db285c96 (tests not re-run by Tech Lead). After a credits failure (reason 'credits', Auto or the busy switch on) the queue is rebuilt: other providers first (the queue's own, else at most 2 fresh ones from the ranked pool, one per provider, skipping unavailable and cooling models), then the same provider's models with free ones first; models already tried are dropped; MAX_ATTEMPTS is raised to attempt+2, never past 6, so the loop stays bounded. The /api/models refetch runs only when the ranked pool has no other provider, at most once per credits failure, inside the bounded loop; a failed fetch keeps the known list. smallerTokens: one retry on the same model (attempt 1, no steps, no text) at a quarter of max_tokens, never under 512, only for a 402 that says to lower max_tokens without a number. Root cause of run 3 unproven: this covers a half-loaded or stale model list and a queue holding only the failing provider's models; it does not cover a 402 whose wording outOfCredits does not recognise, a job whose ranking leaves one model, or a picked model with the busy switch off (by design). Recommend the server log the queue length and providers at a credits failure so a repeat is diagnosable. No textual conflict with rt3-try-then-report 78dd73e5 (git merge-tree clean).

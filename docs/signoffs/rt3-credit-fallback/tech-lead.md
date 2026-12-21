---
piece: rt3-credit-fallback
role: tech-lead
sha: f86849bb
verdict: PASS
date: 2026-12-21
---

Supersedes my PASS at db285c96 (b8209a9c). Diff check of f86849bb. Logs: one server console.warn and one page console.info on a credits failure, with provider ids, counts, attempt, max_tokens and auto only: no key, no model text, no message text. e2e change judged on its merits: the fake 402 is OpenRouter's no-number wording ('maximum cost exceeds your available credits ... lower max_tokens'), so the second ask is smallerTokens' retry on the same model at a quarter of max_tokens (min 512). It is bounded to one: it fires only at server attempt 1 with no steps and no text, and cannot stack with the 'can only afford N' retry (that one also needs attempt 1, and each continue moves to attempt 2). When the retry also 402s, the error reaches the page with reason 'credits' and the page rebuilds the queue other-providers-first at once (afterCreditsFailure), so the move-on is unchanged; the e2e still asserts the next model answers and that the broke model is not asked on the next message. Cost of the retry: one refused request and a little time when the balance is truly empty; gain: a low balance can still answer. Trade-off noted: the retried reply has a quarter of the room and can be cut short on a long answer. Tests not re-run by Tech Lead (fresh gate running).

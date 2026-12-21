# Security review: rt3-credit-fallback at db285c96

Date: 2026-12-21. Reviewer: Security. Asked by the Chief of Staff. Builder: Builder B.

**Rating: MEDIUM.** It changes the order of the shared model fallback. No control changes.

**Verdict: PASS.**

## What changed

- **`src/ui/credit-fallback.js` (new, pure functions).** After a 402, `afterCreditsFailure` puts models from other providers first. If the queue had none, it adds up to 2 from the ranked pool, one per provider. The failed provider's own models come after, free ones first. `attemptsAfterCredits` keeps the limit at 6 or fewer.
- **`chat.js`.** This runs only when `reason === 'credits'` and the chat is on Auto or has "when a model is busy" on (`fallbackOn`). If there's no other provider, `/api/models` is fetched once, through the page's own `getJSON`.
- **`app.js` and `unavailable.js`.** `smallerTokens`: a 402 that asks for a lower max_tokens without a number gets one retry on the same model with a quarter of the room (never under 512). That happens only on the first attempt, before any step or text.

## Checks

- **No new place a chat can go.** Sending a hand-picked chat to other providers already required the "when a model is busy" setting: `fallbackOn` was already adding `rankModels(...)` from every provider. The new code draws from the same `rankModels` pool, which already excludes:
  - local models (LM-4);
  - unavailable models;
  - models that are resting.

  It also skips models already tried. A local-only chat (`offlineLocal`) isn't touched.
- **Error text stays redacted.** The page shows `result.errorInfo.message`, which the server builds from `redactSecrets(err.message)` (`app.js:4965`). This piece adds no new error text path.
- **No key reaches the page.** The extra `/api/models` call returns the same catalogue the page loads at start (no keys), with the page's own token.
- **Limits.** At most 6 attempts and 2 added providers; the catalogue is fetched again only once per credits failure; the smaller-room retry happens once. A 402 loop can't run forever.
- **Tests.** I ran `node --test test/rt3-credit-fallback.test.js` at db285c96: 8/8 pass. `node --check src/ui/credit-fallback.js` passes. I ran only this file, because Builder B's gate was running.

## Not blocking

- **N1:** after a 402 on a hand-picked model, the reply can now come from another provider sooner than before, if the queue had none. This depends on the same setting as before, and the reply says which model answered. Worth a line in the help text if it isn't there.

## Re-check at f86849bb (supersedes db285c96): PASS

- **Server log line (`app.js`).** It's written only when `reason === 'credits'`. It holds:
  - `providerId`: the provider that was just called and refused;
  - the attempt number and attempts left, each through `Number()`;
  - `maxTokens`, a number Bunny computes itself;
  - `auto`, through `Boolean()`.

  No key, header, prompt, reply or error text.
- **Page console line (`chat.js`).** It holds the failed provider's id, the queue's provider ids, its length, the attempt numbers and model counts. No model text, prompt, reply or error text.
- **e2e.** `lt2-credits.spec.js` now expects the expensive model to be asked twice: once as set, and once with less room after the 402 asks for a lower max_tokens. That matches `smallerTokens`'s single retry.
- **Tests.** I ran `node --test test/rt3-credit-fallback.test.js` at f86849bb: 8/8 pass. `node --check` passes on `chat.js` and `app.js`.

/**
 * RT3: what to try next after a model answered "not enough credits" (HTTP 402, "maximum cost exceeds your available credits").
 *
 * The account that refused one pricey model will refuse its other pricey models too, so the next models come from OTHER providers first
 * (a free one that works beats a second model on the account that just said no); a cheaper model of the same provider comes only after those.
 * Pure functions, so the order can be tested without a page.
 */

const sameModel = (a, b) => a.providerId === b.providerId && a.id === b.id;

/**
 * The models still to try after a credits failure on `failed`.
 *   queue  what was left to try, in order
 *   pool   every model that could be asked for this job (already without unavailable and cooling ones), best first
 *   tried  the models already asked in this send (the failed one included)
 * Other providers first (the queue's own, then the best of the pool, at most `extra` of them when the queue had none), then the same provider's models, free ones first.
 */
export function afterCreditsFailure({ queue, pool = [], tried = [], failed, extra = 2 }) {
  const seen = (m) => tried.some((t) => sameModel(t, m));
  const left = queue.filter((m) => !seen(m));
  const others = left.filter((m) => m.providerId !== failed.providerId);
  const same = left.filter((m) => m.providerId === failed.providerId);
  if (!others.length) {
    const inQueue = (m) => left.some((q) => sameModel(q, m));
    const fresh = pool.filter((m) => m.providerId !== failed.providerId && !seen(m) && !inQueue(m) && !m.unavailable && !(m.coolingUntil && m.coolingUntil > Date.now()));
    // one model per provider first, so a second provider gets its turn before the first one's other models
    const byProvider = new Map();
    for (const m of fresh) if (!byProvider.has(m.providerId)) byProvider.set(m.providerId, m);
    others.push(...[...byProvider.values()].slice(0, extra));
  }
  const cheaperFirst = [...same].sort((a, b) => Number(Boolean(b.free)) - Number(Boolean(a.free)));
  return [...others, ...cheaperFirst];
}

/** How many attempts a send may make: a credits failure keeps room for two more tries (the other providers), never past six. */
export function attemptsAfterCredits(maxAttempts, attempt) {
  return Math.min(6, Math.max(maxAttempts, attempt + 2));
}

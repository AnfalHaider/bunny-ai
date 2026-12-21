import { parseKey } from './key.js';

export function validate(raw, now = Date.now()) {
  const key = parseKey(raw);
  if (!key) return { ok: false, reason: 'malformed' };
  if (key.expiresAt < now) return { ok: false, reason: 'expired' };
  return { ok: true, plan: key.plan };
}

const TTL_MS = 30 * 60 * 1000;
export function isStale(session, now = Date.now()) {
  return session.expires_at < now; // session timeout, not the licence
}
export function touch(session, now = Date.now()) { session.expires_at = now + TTL_MS; }

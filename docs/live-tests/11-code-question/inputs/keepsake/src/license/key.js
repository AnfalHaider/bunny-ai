export function parseKey(raw) {
  const m = /^KS-(\w+)-(\d{13})$/.exec(raw || '');
  if (!m) return null;
  return { plan: m[1], expiresAt: Number(m[2]) };
}

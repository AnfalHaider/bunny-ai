// What the Artifacts page shows and when it deletes: no page code here, so it is tested on its own.

/** The list after search, age ("older than N days"), kind and order. */
export function shownList(list, { q = '', days = 0, kind = '', sort = 'new' } = {}, now = Date.now()) {
  const words = q.trim().toLowerCase();
  const when = (a) => Date.parse(a.updatedAt) || 0;
  const out = list.filter((a) => (!words || `${a.name} ${a.title} ${a.preview}`.toLowerCase().includes(words))
    && (!days || now - when(a) > days * 86_400_000) && (!kind || a.label === kind));
  if (sort === 'name') return out.sort((x, y) => String(x.name).localeCompare(String(y.name)));
  return out.sort((x, y) => (sort === 'old' ? when(x) - when(y) : when(y) - when(x)));
}

/** By chat: groups in the order of their newest artifact, newest first inside each. */
export function chatGroups(list) {
  const groups = new Map();
  for (const a of [...list].sort((x, y) => (Date.parse(y.updatedAt) || 0) - (Date.parse(x.updatedAt) || 0))) {
    const key = a.sessionId ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  return [...groups].map(([sessionId, items]) => ({ sessionId, items }));
}

/** Chat id → its name. A private chat's title is never shown here. */
export const chatNames = (sessions) => new Map(sessions.map((s) => [s.id, s.incognito ? '' : s.title]));

export const askedNames = (names) => (names.length > 5 ? [...names.slice(0, 5), `and ${names.length - 5} more`] : names);

/** A single delete waits: nothing is removed until the time has passed, so closing the page or Bunny before then keeps the artifact. */
export function createDeleter({ remove, wait = 10_000 }) {
  const pending = new Map();
  return {
    add(id) { if (!pending.has(id)) pending.set(id, setTimeout(() => { pending.delete(id); remove(id); }, wait)); },
    undo(id) { clearTimeout(pending.get(id)); pending.delete(id); },
    has: (id) => pending.has(id),
  };
}

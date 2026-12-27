// R3 (folder menu): the folders this PC's own chats and projects already used, newest first, at most five. No new store: it is read from the chats and projects. Only
// folders that still exist and that today's picker would accept are listed. The list is for Bunny's window on this PC; a phone or browser never gets it (the routes say so).
// Choosing one is a pick like any other: `pick(ref)` runs the same checks as the picker and marks the folder chosen for this launch; everything after that (the folder check,
// the card for a wide folder, the trust question, the permission mode) is the same path a picked folder takes.
import { createHash, randomBytes } from 'node:crypto';

const LIMIT = 5;

/**
 * @param {{ sessions: { list: Function }, projects: { list: Function }, checkFolder: (f: string) => Promise<{ ok: boolean, folder?: string }>, neverBrowse: (f: string, dataDir: string) => Promise<boolean>, chooseFolder: (f: string) => Promise<boolean>, dataDir: string }} d
 */
export function createRecentFolders({ sessions, projects, checkFolder, neverBrowse, chooseFolder, dataDir }) {
  /** ref -> real folder, for the last list handed out. A ref is a hash of the folder with a salt made at launch: the same folder has the same ref in every list. */
  const refs = new Map();
  const salt = randomBytes(16);
  const refOf = (folder) => createHash('sha256').update(salt).update(folder.toLowerCase()).digest('hex').slice(0, 32);

  async function list() {
    const rows = [];
    for (const s of await sessions.list({ includeArchived: false })) if (s.folder && !s.incognito) rows.push({ folder: s.folder, at: String(s.updatedAt ?? '') });
    for (const p of await projects.list()) if (p.folder) rows.push({ folder: p.folder, at: String(p.updatedAt ?? p.createdAt ?? '') });
    rows.sort((a, b) => b.at.localeCompare(a.at));
    const seen = new Set();
    const out = [];
    refs.clear();
    for (const row of rows) {
      if (out.length >= LIMIT) break;
      const r = await checkFolder(row.folder).catch(() => ({ ok: false }));
      if (!r.ok || seen.has(r.folder.toLowerCase())) continue;
      if (await neverBrowse(r.folder, dataDir).catch(() => true)) continue;
      seen.add(r.folder.toLowerCase());
      const ref = refOf(r.folder);
      refs.set(ref, r.folder);
      out.push({ ref, folder: r.folder, name: r.folder.split(/[\\/]/).filter(Boolean).pop() ?? r.folder });
    }
    return out;
  }

  /** The main process asks with a ref from the last list; the folder is checked again and marked as chosen exactly as the native picker does. */
  async function pick(ref) {
    const folder = typeof ref === 'string' ? refs.get(ref) : null;
    if (!folder) return { ok: false, reason: 'That folder is no longer in the list.' };
    const r = await checkFolder(folder).catch(() => ({ ok: false }));
    if (!r.ok || !(await chooseFolder(r.folder))) return { ok: false, reason: 'Bunny cannot work in that folder any more.' };
    return { ok: true, folder: r.folder };
  }

  return { list, pick };
}

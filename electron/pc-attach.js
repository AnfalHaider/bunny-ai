// F5: attach one result of "Find a file on this PC". The page sends a result REF, never a path. The server judges the ref again (excluded folders, links, kind, size, secret
// content) and names the real file; this module reads it the checked way (one handle, a plain file, 30 MB) and hands back the bytes. Bunny's own window's top frame only.
import { realpath as fsRealpath } from 'node:fs/promises';
import { readPlainFile } from './attach-files.js';

const same = (a, b) => String(a).replace(/\//g, '\\').toLowerCase() === String(b).replace(/\//g, '\\').toLowerCase();

/** @param {{ resolve: (ref: string) => Promise<{ ok: boolean, real?: string, reason?: string }>, allowedSender: (event: object) => boolean, readFile?: Function }} d */
export function createPcAttach({ resolve, allowedSender, readFile = readPlainFile, realpath = fsRealpath }) {
  return async function attach(event, ref) {
    if (!allowedSender(event)) return { ok: false, message: 'Not allowed' };
    if (typeof ref !== 'string' || !ref || ref.length > 80) return { ok: false, message: 'That result is not valid.' };
    let found;
    try { found = await resolve(ref); } catch { return { ok: false, message: 'Bunny could not look that result up.' }; }
    if (!found?.ok || !found.real) return { ok: false, message: found?.reason ?? 'That result is no longer available.' };
    // the path the server judged must still be the real path of that file, before the read and after it (a folder swapped for a link in between is caught)
    const stillThere = async () => { try { return same(await realpath(found.real), found.real); } catch { return false; } };
    if (!(await stillThere())) return { ok: false, message: 'The file changed. Search again.' };
    const got = await readFile(found.real);
    if (!got.file) return { ok: false, message: got.skipped ?? 'The file could not be read.' };
    if (!(await stillThere())) return { ok: false, message: 'The file changed. Search again.' };
    return { ok: true, file: got.file };
  };
}

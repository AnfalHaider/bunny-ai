// F5: "Find a file on this PC" in the "+" menu. The person types words, sees names, folders and dates, and attaches one file. Two calls, both for Bunny's own window:
//   find(words)    the search (nothing goes to a model; the results go to the window only)
//   attachRef(ref) judges a result again at attach time and says which real file the main process may read (it reads it itself, through one handle)
// The page never sends a path. The same refusals apply twice: in the list and again at attach.
import { lstat, realpath } from 'node:fs/promises';
import { extname } from 'node:path';
import { canOpen } from './pcService.js';
import { addRefs, createPcTurn, textLooksSecret } from './pcTools.js';
import { readDocument as defaultRead } from './documents.js';

export const FIND_MAX_BYTES = 30 * 1024 * 1024; // as the Attach button
const WORDS_MAX = 120;
const TEXT_KINDS = new Set(['.txt', '.md', '.csv', '.log']);
/** Text as the reader of the attached file will see it: a byte-order mark picks UTF-16, else UTF-8; a file that still holds NUL characters cannot be checked (null). */
function decodeText(buf) {
  let text;
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) text = buf.subarray(2).toString('utf16le');
  else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) text = Buffer.from(buf.subarray(2)).swap16().toString('utf16le');
  else text = buf.toString('utf8');
  return text.includes('\u0000') ? null : text;
}

const PICTURE_KINDS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.heic']); // no text to look at
const norm = (p) => String(p).replace(/\//g, '\\').toLowerCase();

/** @param {{ pc: any, lstatImpl?: Function, realpathImpl?: Function, read?: Function }} d */
export function createPcFind({ pc, lstatImpl = lstat, realpathImpl = realpath, read = defaultRead }) {
  /** Why this result may not be attached, or '' when it may. Judged on the path as listed and on what it really is. */
  async function refusal(entry) {
    const v = await pc.exclusions.allowedPath(entry.path);
    if (!v.ok) return 'Bunny does not open files there.';
    if (!canOpen(v.real)) return 'Bunny does not open that kind of file.';
    let info;
    try { info = await lstatImpl(v.real); } catch { return 'The file is gone.'; }
    if (info.isSymbolicLink() || !info.isFile()) return 'Bunny does not open files there.';
    let listed;
    try { listed = await realpathImpl(entry.path); } catch { return 'The file is gone.'; }
    if (norm(listed) !== norm(v.real) || norm(entry.path) !== norm(v.real)) return 'Bunny does not open files there.'; // the listed path went through a link or junction
    if (info.size > FIND_MAX_BYTES) return 'The file is over 30 MB.';
    return '';
  }

  /** @returns {Promise<{ state: 'off'|'ok'|'nothing'|'unavailable'|'timeout'|'busy'|'bad', message?: string, results?: object[] }>} */
  async function find(words, { incognito = false } = {}) {
    if (!pc.enabled()) return { state: 'off', message: 'Search this PC is off.' };
    const text = String(words ?? '').replace(/\s+/g, ' ').trim().slice(0, WORDS_MAX);
    if (!text) return { state: 'bad', message: 'Type a word or two.' };
    const turn = createPcTurn();
    const found = await pc.searcher.search({ terms: text.split(' ') }, { gate: 'person', turn });
    if (found.state !== 'ok') return { state: found.state, message: found.message };
    const kept = [];
    for (const row of found.rows) {
      if (!canOpen(row.path)) continue;
      if (await refusal({ path: row.path })) continue;
      kept.push({ ...row, snippet: '' });
    }
    const label = incognito ? '' : text; // a private chat leaves no words on disk
    if (!kept.length) { pc.activity.log({ who: 'you', kind: 'search', results: 0, label }); return { state: 'nothing', message: 'No results.' }; }
    const entries = addRefs(turn, kept.slice(0, 30));
    for (const e of entries) e.chat = 'window';
    pc.remember?.(entries);
    pc.activity.log({ who: 'you', kind: 'search', results: entries.length, label });
    return { state: 'ok', results: entries.map((e) => ({ ref: e.ref, name: e.name, folder: e.folder, modified: e.modified, size: e.size })) };
  }

  /** For the main process only. @returns {Promise<{ ok: true, real: string, name: string } | { ok: false, reason: string }>} */
  async function attachRef(ref) {
    const entry = pc.refStore.get(String(ref ?? ''));
    if (!entry || entry.chat !== 'window') return { ok: false, reason: 'That result is no longer available. Search again.' };
    const why = await refusal(entry);
    if (why) return { ok: false, reason: why };
    // everything that would be attached is looked at: the whole of a text file, the extracted text of a document; one that cannot be looked at in full is not attached
    const got = await pc.exclusions.readAllowed(entry.path, { maxBytes: FIND_MAX_BYTES });
    if (!got.ok) return { ok: false, reason: got.reason ? `Bunny does not open that file: ${got.reason}.` : 'Bunny does not open files there.' };
    if (got.partial) return { ok: false, reason: 'The file is over 30 MB.' };
    const kind = extname(got.real).toLowerCase();
    if (!PICTURE_KINDS.has(kind)) {
      let text;
      try { text = TEXT_KINDS.has(kind) ? decodeText(got.buffer) : String((await read(got.buffer, { name: entry.name }))?.text ?? ''); } catch { return { ok: false, reason: 'Bunny could not check that file for passwords or keys.' }; }
      if (text === null) return { ok: false, reason: 'Bunny could not check that file for passwords or keys.' };
      if (textLooksSecret(text)) return { ok: false, reason: 'It looks like it holds a password or key.' };
    }
    return { ok: true, real: got.real, name: entry.name };
  }

  return { find, attachRef };
}

/**
 * v0.1.23 C ("everywhere" jobs stopped early: the old value was never searched for in the other files):
 * after an edit that REPLACED a value, a note names the files where the old value still stands. It only names; it never edits, never refuses, never says the person wanted it everywhere.
 *   - the value is the changed token (what differs between old_text and new_text, widened to the whole word/number): "3.1.0", not the line around it;
 *   - too common or too short to mean anything: under 4 characters, or true/false/null/none/yes/no/on/off/undefined/default/..., or only digits and punctuation under 4 characters: never searched;
 *   - history files (changelogs, release notes, lock files, minified files) and files the person said to leave alone (the existing leave-out reader: "but not X", "leave X alone", "ignore X", "skip X") are not listed;
 *   - the workspace's own read gates are asked first, for every folder and file, before it is walked into or opened (canRead: a protected path, a path the person's read rules hide); no gate given means no search;
 *   - a file isSecretPath() covers (credentials, keys, .env, .git and the like) is never opened, searched or named;
 *   - a file the person said not to read or open ("don't read X") is covered by the same leave-out reader as "leave X alone";
 *   - a file that any standing limit of the chat covers (don't change / touch, only change X, don't delete / rename / move: asked of the code that enforces them, never read from the person's words here) is never opened, searched or named; a doubt means not listed;
 *   - a value found in more than 12 files is too common to be one thing: no note;
 *   - at most 3 notes in a reply, one per old value.
 */
import { opendirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isSecretPath } from './limits.js';
import { isLinkedElsewhere } from '../linked.js';

const TEXT_FILE = /\.(?:md|markdown|txt|csv|tsv|json|ya?ml|toml|ini|html?|xml|rst|js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|rb|php|sh|ps1|css|env\.example)$/i;
const SKIP_DIR = /^(?:node_modules|dist|build|coverage|__pycache__|out-tsc|target|vendor)$/i;
const HISTORY = /(?:^|\/)(?:changelog|changes|history|release[-_ .]?notes?|releases|news|migrations?)(?:\.[a-z]+)?$|(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|npm-shrinkwrap\.json)$|\.min\.(?:js|css)$|\.lock$/i;
const COMMON = new Set(['true', 'false', 'null', 'none', 'yes', 'no', 'on', 'off', 'undefined', 'default', 'name', 'type', 'text', 'data', 'value', 'item', 'items', 'list', 'file', 'test', 'tests', 'this', 'that', 'with', 'from', 'null', 'void', 'main', 'node', 'html', 'body', 'json', 'self', 'args', 'size', 'time', 'date', 'user', 'id', 'key']);
const MAX_FILES = 300, MAX_FILE_BYTES = 300_000, MAX_TOTAL_BYTES = 4_000_000, MAX_LISTED = 6, MAX_HITS = 12, MAX_NOTES = 3;

const isWordChar = (c) => /[\w.\-]/.test(c);
/** The old value of a replacement: the part of old_text that differs from new_text, widened to the whole word or number. '' when there is none (an insertion, no change). */
export function changedToken(oldText, newText) {
  const a = String(oldText ?? ''), b = String(newText ?? '');
  if (!a || a === b) return '';
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p += 1;
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s += 1;
  let from = p, to = a.length - s;
  if (to <= from) return ''; // nothing of the old text is gone
  while (from > 0 && isWordChar(a[from - 1])) from -= 1;
  while (to < a.length && isWordChar(a[to])) to += 1;
  const tok = a.slice(from, to).replace(/^[.\-]+|[.\-]+$/g, '');
  return /\n/.test(tok) ? '' : tok;
}
/** Is this value worth searching for? */
export function searchable(tok) {
  const t = String(tok ?? '');
  if (t.length < 4 || t.length > 80) return false;
  if (COMMON.has(t.toLowerCase())) return false;
  if (/^[\d.\-_]+$/.test(t) && t.replace(/[^\d]/g, '').length < 2) return false; // "1.0": digits and dots, two digits or fewer
  if (!/[a-z0-9]/i.test(t)) return false;
  return true;
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function walk(root, canRead) {
  const out = []; let seen = 0; const skippedDirs = []; // folders never read (node_modules, vendor...): the person may still name one to leave alone, so they are shown to the leave-out reader
  const go = (dir, rel, depth) => {
    let d; try { d = opendirSync(dir); } catch { return true; }
    try {
      for (let e = d.readSync(); e; e = d.readSync()) {
        if ((seen += 1) > 3000) return false;
        if (e.name.startsWith('.')) continue;
        if (e.isDirectory()) { if (!canRead(`${rel}${e.name}`)) continue; if (SKIP_DIR.test(e.name)) skippedDirs.push(`${rel}${e.name}/x`); else if (depth < 4 && go(join(dir, e.name), `${rel}${e.name}/`, depth + 1) === false) return false; }
        else if (e.isFile() && TEXT_FILE.test(e.name) && canRead(`${rel}${e.name}`)) { out.push(`${rel}${e.name}`); if (out.length > MAX_FILES) return false; }
      }
    } finally { d.closeSync(); }
    return true;
  };
  try { return go(root, '', 0) === false ? null : { files: out, skippedDirs }; } catch { return null; }
}
/**
 * @param {{ root: string, typed?: string[], leftOut?: (typed: string, files: string[]) => Set<string>|null, mayList?: (rel: string) => boolean, canRead?: (rel: string) => boolean }} ctx
 * @param {{ noted: Set<string>, count: number }} memo  per reply (ctx.state.b)
 * @returns {string|undefined} the note
 */
/** Does the replaced value look like a secret? (the file's name or the old text names key / token / secret / password, or the value is 20+ characters of mixed letters and digits): then the note does not quote it again. */
const SECRETISH = /key|token|secret|passw|credential|bearer/i;
export const looksSecret = (tok, oldText, path) => SECRETISH.test(String(path ?? '')) || SECRETISH.test(String(oldText ?? '')) || (tok.length >= 20 && /[a-z]/i.test(tok) && /\d/.test(tok));
export function staleNote({ root, typed, leftOut, mayList, canRead, path }, memo, edits) {
  if (!root || memo.count >= MAX_NOTES || typeof canRead !== 'function') return undefined; // no read gate to ask: no search (fails closed)
  for (const e of edits) {
    const tok = changedToken(e.old_text, e.new_text);
    if (!searchable(tok) || memo.noted.has(tok.toLowerCase())) continue;
    if (String(e.new_text ?? '').includes(tok)) continue; // the old value is still meant to be there
    memo.noted.add(tok.toLowerCase());
    const found = walk(root, canRead); if (!found) return undefined; // a big folder is a repository: nothing is said
    const skippedDirs = found.skippedDirs;
    const all = found.files; // the leave-out reader sees every file, so a leave-out that names a limited or secret file still matches
    const skip = leftOut ? leftOut((Array.isArray(typed) ? typed : []).join('\n'), [...all, ...skippedDirs]) : new Set();
    if (!skip) return undefined; // a leave-out that cannot be matched to files: no note (as the unread-files note)
    const re = new RegExp(`(?<![\\w.])${escapeRe(tok)}(?![\\w]|\\.\\d)`, /[a-z]/i.test(tok) ? 'gi' : 'g'); // a badge URL ("version-3.1.0-blue") counts; a longer number ("12.8.3") does not
    const hits = []; let bytes = 0;
    for (const f of all) {
      if (isSecretPath(f) || (mayList && !mayList(f))) continue; // a secrets file, or a file a standing limit of the chat covers (asked of the limit code), is never opened, searched or named
      if (HISTORY.test(f) || skip.has(f.toLowerCase())) continue;
      let size = 0; try { size = statSync(join(root, f)).size; } catch { continue; }
      if (size > MAX_FILE_BYTES || (bytes += size) > MAX_TOTAL_BYTES) continue;
      if (isLinkedElsewhere(join(root, f))) continue;
      let text; try { text = readFileSync(join(root, f), 'utf8'); } catch { continue; }
      const n = (text.match(re) ?? []).length;
      if (n) hits.push({ f, n });
    }
    if (!hits.length || hits.length > MAX_HITS) continue;
    memo.count += 1;
    for (const h of hits) (memo.left ??= []).push({ f: h.f, re }); // asked about once more when the reply ends
    const shown = hits.slice(0, MAX_LISTED).map((h) => `${h.f}${h.n > 1 ? ` (${h.n}×)` : ''}`).join(', ');
    const said = looksSecret(tok, e.old_text, e.path ?? path) ? 'the value you replaced' : `the text you just replaced, "${tok}",`;
    return `(Note: ${said} still appears in: ${shown}${hits.length > MAX_LISTED ? ` and ${hits.length - MAX_LISTED} more` : ''}. Bunny changed nothing there. Change one only if the request covers it; leave a file the person said to leave, and a record of the past (log, notes, archive).)`;
  }
  return undefined;
}

/** The line for the end of a reply: files a note named that the reply neither changed nor mentions, and that still hold the old value. '' when there is none. */
export function stillStale({ root, memo, written = [], reply = '' }) {
  const norm = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const changed = new Set(written.map(norm));
  const said = norm(reply);
  const left = [];
  for (const { f, re } of memo?.left ?? []) {
    if (left.includes(f) || changed.has(norm(f)) || said.includes(norm(f.split('/').pop()))) continue;
    const at = join(root, f);
    try { if (isLinkedElsewhere(at) || statSync(at).size > MAX_FILE_BYTES) continue; re.lastIndex = 0; if (!readFileSync(at, 'utf8').match(re)) continue; } catch { continue; }
    left.push(f);
  }
  if (!left.length) return '';
  return `Bunny's check: the text that was replaced still appears in ${left.slice(0, MAX_LISTED).map((f) => `\`${f}\``).join(', ')}${left.length > MAX_LISTED ? ` and ${left.length - MAX_LISTED} more` : ''}. Bunny changed nothing there.`;
}

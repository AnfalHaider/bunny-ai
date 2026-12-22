/**
 * v0.1.20 (a live run): "Save the report and data in out" ended with a Document artifact, no file in `out`, and a summary that said "Left: Nothing".
 * When the person's words name a folder or a file to save in, the end of the reply is checked against the disk: what was named has to exist.
 * Pure text and file-system reads; nothing is written here.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, sep } from 'node:path';

const NOT_A_FOLDER = new Set(['this', 'that', 'the', 'a', 'an', 'it', 'there', 'here', 'my', 'your', 'our', 'memory', 'chat', 'chats', 'notes', 'table', 'list', 'report', 'summary', 'file', 'files', 'folder', 'folders', 'directory', 'document', 'documents', 'artifact', 'artifacts', 'one', 'place', 'new', 'same', 'order', 'full', 'short', 'plain', 'detail', 'bulk', 'total', 'english', 'urdu', 'case', 'time', 'parallel', 'turn', 'brief', 'summary']);
const FILE_EXT = 'md|txt|csv|json|docx|pdf|xlsx|html|pptx|xml|yaml|yml';
const clean = (name) => String(name ?? '').trim().replace(/^[`"'(\[]+|[`"')\].,;:!?]+$/g, '').replace(/^\.[\\/]/, '').replace(/[\\/]+$/, '').replace(/\\/g, '/');
/** A name that stays inside the work folder: relative, no .., no drive letter. */
export function safeRelative(name) {
  const n = clean(name);
  if (!n || n.length > 120 || isAbsolute(n) || /^[a-z]:/i.test(n) || n.split('/').includes('..') || /[<>|*?"]/.test(n)) return null;
  return n;
}

/**
 * @param {string} text what the person typed
 * @returns {{ folders: string[], files: string[] }} the places they said to save in (relative to the work folder)
 */
export function namedOutputs(text) {
  const said = String(text ?? '');
  const folders = new Set(); const files = new Set(); const sure = new Set();
  // "save the report and data in out", "put it in the folder reports/q4", "export to `out`"
  const place = /\b(?:save|saved|write|put|store|export|output|place|drop|keep)\b[^.\n]{0,100}?\b(?:in|into|to|under|inside|at)\s+(?:the\s+|a\s+|my\s+)?((?:(?:work\s+)?(?:folder|directory|dir)\s+(?:called\s+|named\s+)?)?)([`"']?[\w][\w./\\-]{0,100}[`"']?)(?![\w:./\\-])/gi;
  for (let m = place.exec(said); m; m = place.exec(said)) {
    const raw = clean(m[2]);
    if (!raw || NOT_A_FOLDER.has(raw.toLowerCase())) continue;
    if (new RegExp(`\\.(${FILE_EXT})$`, 'i').test(raw)) { const f = safeRelative(raw); if (f) files.add(f); continue; }
    if (/^(?:https?:|www\.)/i.test(raw)) continue;
    const f = safeRelative(raw); if (f) { folders.add(f); if (m[1]) sure.add(f); }
  }
  // "save it as report.md", "create findings.csv"
  const named = new RegExp(`\\b(?:save|write|create|export|name(?:d)?|call(?:ed)?|as)\\b[^.\\n]{0,60}?([\`"']?[\\w][\\w./\\\\-]*\\.(?:${FILE_EXT}))\\b`, 'gi');
  for (let m = named.exec(said); m; m = named.exec(said)) { const f = safeRelative(m[1]); if (f) files.add(f); }
  // a path written out in the request ("in out/comparison.md", "build site/index.html"): the literal path is the demand, wherever the sentence puts it
  const bare = new RegExp(`(?:^|[\\s\`"'(])((?:[\\w.-]+/)+[\\w.-]+\\.(?:${FILE_EXT}))(?![\\w/])`, 'gi');
  for (let m = bare.exec(said); m; m = bare.exec(said)) { if (/^(?:https?:|www\.)/i.test(m[1]) || said.slice(Math.max(0, m.index - 8), m.index + 1).includes('//')) continue; const f = safeRelative(m[1]); if (f) files.add(f); }
  return { folders: [...folders].filter((f) => !NOT_A_FOLDER.has(f.toLowerCase())).slice(0, 6), files: [...files].slice(0, 8), sure: [...sure] }; // `sure`: folders the person called a folder
}

const filesUnder = (dir, depth = 0) => {
  let n = 0;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    if (e.isFile()) n += 1;
    else if (e.isDirectory() && depth < 3) n += filesUnder(join(dir, e.name), depth + 1);
  }
  return n;
};

/** What was named and is not there: a folder with no file in it (or no folder), a file that does not exist. */
export function missingOutputs(root, named) {
  if (!root) return [];
  const missing = [];
  const inside = (rel) => { const full = normalize(join(root, rel)); return full === root || full.startsWith(root.endsWith(sep) ? root : root + sep) ? full : null; };
  for (const f of named?.folders ?? []) {
    const full = inside(f);
    if (!full) continue;
    const isDir = existsSync(full) && statSync(full).isDirectory();
    if (!isDir && !(named.sure ?? []).includes(f)) continue; // a name that is not a folder here and was not called one ("save it in the project") is not a demand
    if (!isDir || filesUnder(full) === 0) missing.push(`${f}/ (no file in it)`);
  }
  for (const f of named?.files ?? []) {
    const full = inside(f);
    if (!full) continue;
    if (!existsSync(full) || !statSync(full).isFile()) missing.push(f);
  }
  return missing;
}

/** A file with the same name as the one asked for, somewhere else under the work folder (a wrong path): its path relative to the folder, or null. */
export function findElsewhere(root, rel) {
  if (!root) return null;
  const base = String(rel ?? '').split('/').pop().toLowerCase();
  if (!base) return null;
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of entries) {
      if (e.isFile() && e.name.toLowerCase() === base) { const found = join(dir, e.name); try { if (statSync(found).size > 0) return found; } catch { /* gone */ } }
    }
    for (const e of entries) {
      if (e.isDirectory() && depth < 3 && !/^(?:node_modules|\.git)$/.test(e.name)) { const hit = walk(join(dir, e.name), depth + 1); if (hit) return hit; }
    }
    return null;
  };
  const hit = walk(root, 0);
  return hit ? hit.slice(root.length).replace(/^[\\/]+/, '').replace(/\\/g, '/') : null;
}

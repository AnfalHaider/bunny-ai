/**
 * v0.1.20 piece F: which models are known to do Code jobs. The list is data (src/providers/codeReady.json, written by the model-eval run, piece H): { "models": [{ "id", "result", "date" }] }
 * (a bare array, or plain ids, is read the same way). A model is on it only with a passing record; nothing here adds one. No file, or an empty one, means nothing is known yet.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_FILE = fileURLToPath(new URL('./codeReady.json', import.meta.url));
let cache = { file: null, mtime: -1, ids: new Set() };

function idOf(entry) {
  const raw = typeof entry === 'string' ? entry : (entry?.id ?? entry?.model ?? '');
  return String(raw).trim().replace(/^models\//, '').toLowerCase();
}

/** The ids on the list (lower case). Re-read only when the file changes. */
export function codeReadyIds(file = DEFAULT_FILE) {
  let mtime = -1;
  try { mtime = fs.statSync(file).mtimeMs; } catch { /* no file yet */ }
  if (cache.file === file && cache.mtime === mtime) return cache.ids;
  let ids = new Set();
  if (mtime >= 0) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const list = Array.isArray(data) ? data : (Array.isArray(data?.models) ? data.models : []);
      ids = new Set(list.map(idOf).filter(Boolean));
    } catch { ids = new Set(); }
  }
  cache = { file, mtime, ids };
  return ids;
}

export function isCodeReady(id, file) {
  return codeReadyIds(file).has(String(id ?? '').trim().replace(/^models\//, '').toLowerCase());
}

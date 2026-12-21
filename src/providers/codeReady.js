/**
 * v0.1.20 piece F: which models are known to do Code jobs. The list is data (src/providers/codeReady.json, written by the model-eval run, piece H): { "models": [{ "id", "result", "date" }] }
 * (a bare array, or plain ids, is read the same way). A model is on it only with a passing record; nothing here adds one. No file, or an empty one, means nothing is known yet.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** A model id as every reader and writer compares it: lower case, no provider prefix (up to the last "/"), no ":free" style suffix. */
export const normModelId = (id) => String(id ?? '').trim().toLowerCase().split('/').pop().replace(/:.*$/, '').trim();

const DEFAULT_FILE = fileURLToPath(new URL('./codeReady.json', import.meta.url));
let cache = { file: null, mtime: -1, ready: new Set(), not: new Set() };

function idOf(entry) {
  const raw = typeof entry === 'string' ? entry : (entry?.id ?? entry?.model ?? '');
  return normModelId(raw);
}
const norm = (id) => normModelId(id);
const ids = (list) => new Set((Array.isArray(list) ? list : []).map(idOf).filter(Boolean));

function load(file) {
  let mtime = -1;
  try { mtime = fs.statSync(file).mtimeMs; } catch { /* no file yet */ }
  if (cache.file === file && cache.mtime === mtime) return cache;
  let ready = new Set(); let not = new Set();
  if (mtime >= 0) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      ready = ids(Array.isArray(data) ? data : data?.models);
      not = ids(data?.notReady);
    } catch { ready = new Set(); not = new Set(); }
  }
  cache = { file, mtime, ready, not };
  return cache;
}

/** The ids listed as passing (lower case). Re-read only when the file changes. */
export function codeReadyIds(file = DEFAULT_FILE) { return load(file).ready; }

/** Small-model rule: nano, mini and A1B to A3B-class (about 3B active parameters or fewer) are not trusted with Code jobs until a record says so. */
export function looksSmall(id) { return /(^|[^a-z0-9])(nano|mini)([^a-z0-9]|$)|(^|[^a-z0-9])a[1-3]b([^a-z0-9]|$)/i.test(norm(id)); }

/** Tri-state: 'ready' (listed in models), 'notReady' (listed in notReady, or small and not listed as ready), 'unknown' (anything else: allowed as before). Never "not in models" alone. */
export function codeState(id, file = DEFAULT_FILE) {
  const { ready, not } = load(file);
  const k = norm(id);
  if (ready.has(k)) return 'ready';
  if (not.has(k) || looksSmall(k)) return 'notReady';
  return 'unknown';
}

export function isCodeReady(id, file) { return codeState(id, file) === 'ready'; }

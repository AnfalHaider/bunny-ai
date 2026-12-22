/**
 * v0.1.20 piece F: which models are known to do Code jobs. The list is data (src/providers/codeReady.json, written by the model-eval run, piece H): { "models": [{ "id", "result", "date" }] }
 * (a bare array, or plain ids, is read the same way). A model is on it only with a passing record; nothing here adds one. No file, or an empty one, means nothing is known yet.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_FILE = fileURLToPath(new URL('./codeReady.json', import.meta.url));
let cache = { file: null, mtime: -1, ready: new Set(), not: new Set() };
let override; // undefined = read the file; null = no list; { ready, notReady } = a list set by a test (the one test hook, used by the wrappers in harness/approvals.js and harness/toolSet.js)
/** Test hook: undefined reads the file again; null means no list; { ready: [ids], notReady: [ids] } sets one. */
export function setCodeReadyOverride(value) { override = value === undefined ? undefined : value === null ? { ready: new Set(), not: new Set() } : { ready: ids(value.ready ?? value.models), not: ids(value.notReady) }; }

/** One id form for every comparison: lower case; no provider prefix (up to the last "/", which also drops "models/"); no ":tag" such as ":free". */
export function normModelId(id) {
  let s = String(id ?? '').trim().toLowerCase();
  s = s.slice(s.lastIndexOf('/') + 1);
  return s.replace(/:[^:]*$/, '');
}
const norm = normModelId;
function idOf(entry) { return norm(typeof entry === 'string' ? entry : (entry?.id ?? entry?.model ?? '')); }
const ids = (list) => new Set((Array.isArray(list) ? list : []).map(idOf).filter(Boolean));

function load(file) {
  if (override !== undefined) return override;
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

/** The one small-model rule (pieces A, D and F import it): nano, tiny, micro; A1B to A3B active parameters; 8B or fewer dense. Not "mini": gpt-4o-mini and o4-mini are unknown until a record says otherwise. */
export function looksSmall(id) {
  const k = norm(id);
  if (/(^|[^a-z0-9])(nano|tiny|micro)([^a-z0-9]|$)/.test(k) || /(^|[^a-z0-9])a[1-3](?:\.\d+)?b([^a-z0-9]|$)/.test(k)) return true;
  const dense = /(^|[^a-z0-9.])(\d+(?:\.\d+)?)b([^a-z0-9]|$)/.exec(k);
  return Boolean(dense && Number(dense[2]) <= 8);
}

/** Tri-state: 'ready' (listed in models), 'notReady' (listed in notReady, or small and not listed as ready), 'unknown' (anything else: allowed as before). Never "not in models" alone. */
export function codeState(id, file = DEFAULT_FILE) {
  const { ready, not } = load(file);
  const k = norm(id);
  if (not.has(k)) return 'notReady'; // a failed record wins over a pass
  if (ready.has(k)) return 'ready';
  if (looksSmall(k)) return 'notReady';
  return 'unknown';
}

/** The ids listed as tested and failed (lower case). */
export function codeNotReadyIds(file = DEFAULT_FILE) { return load(file).not; }

export function isCodeReady(id, file) { return codeState(id, file) === 'ready'; }

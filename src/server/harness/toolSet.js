/**
 * Piece A (v0.1.20): one read, list, grep, glob, edit, write and run tool set for a chat with a folder.
 *  - search_pc and read_pc_file are not offered in Code mode with a folder, until the person's own words point outside the folder (a path outside it, "on my PC", "in Downloads").
 *    That also keeps PC file text, and with it the PC-text taint, out of folder work.
 *  - the artifact tools are not offered in Code mode unless the person's words say artifact, preview or "show me".
 *  - each overlapping pair of tools gets a "use this, not that" sentence.
 *  - small-model profile: a model that is not known to cope with a big tool list, or that has already failed 3 argument checks in this chat, is offered at most 15 tools by job.
 * It only removes tools or adds words to a description: it never offers a tool the reply was not given, so nothing here widens what Bunny can do.
 */
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { argFailures, registerCtx } from './toolArgs.js';

export const SMALL_PROFILE_MAX = 15;
export const FAILS_FOR_SMALL_PROFILE = 3;
const PC_TOOL_NAMES = new Set(['search_pc', 'read_pc_file']);
const ARTIFACT_TOOL_NAMES = new Set(['create_artifact', 'update_artifact']);
// the small profile keeps these, in this order of importance, and nothing else (the list is by job: look, read, change, run, plan, ask)
const SMALL_PROFILE_ORDER = ['read_file', 'list_files', 'write_file', 'edit_file', 'search_files', 'find_files', 'run_command', 'update_tasks', 'ask_user', 'request_capability',
  'web_search', 'read_url', 'find_tools', 'remember', 'check_environment'];

const USE_THIS = {
  write_file: ' Use write_file to make a new file or replace a whole file; to change part of a file that exists, use edit_file.',
  edit_file: ' Use edit_file to change part of a file that exists (old text, new text); to write a new file, use write_file.',
  find_files: ' Use find_files to find files by NAME or pattern; to find text INSIDE files, use search_files.',
  search_files: ' Use search_files to find text INSIDE files; to find files by name, use find_files.',
  read_file: ' Use read_file for any file in the chosen folder (not read_pc_file).',
  read_pc_file: ' Use read_pc_file only for a result of search_pc; for a file in the chosen folder use read_file.',
};

const OUTSIDE_WORDS = /\b(on|in|from) (my|this|the) (pc|computer|laptop|machine|hard (disk|drive))\b|\bmy (downloads|documents|desktop|pictures|onedrive)\b|\b(in|from|on) (the |my )?(downloads|documents|desktop|pictures|onedrive)( folder)?\b|\b(across|all over|anywhere on) (my|this|the) (pc|computer|drive)\b/i;
const WORDS_FOR_ARTIFACT = /\b(artifacts?|preview|show me|mock-?up|prototype|live page|render it)\b/i;
const ABSOLUTE_PATH = /(?:[A-Za-z]:[\\/][^\s"'<>|?*]*|\\\\[^\s"'<>|]+|(?:^|\s)~[\\/][^\s"'<>|]*)/g;

const norm = (p) => resolve(String(p).replace(/^~/, '')).replace(/[\\/]+$/, '').toLowerCase();

/** Do the person's own words point at something outside the chosen folder? (a path outside it, "on my PC", "in Downloads") */
export function pointsOutside(typed, root) {
  const rootN = root ? norm(root) : null;
  for (const text of typed ?? []) {
    const t = String(text ?? '');
    if (OUTSIDE_WORDS.test(t)) return true;
    for (const m of t.matchAll(ABSOLUTE_PATH)) {
      const path = m[0].trim().replace(/[.,;:)]+$/, '');
      const abs = norm(path);
      if (!rootN || !(abs === rootN || abs.startsWith(rootN + sep.toLowerCase()) || abs.startsWith(`${rootN}\\`) || abs.startsWith(`${rootN}/`))) return true;
    }
  }
  return false;
}

let listCache;
/** The Code-ready data file (src/providers/codeReady.json, written by scripts/model-eval): { models: ready, notReady: tested and failed }. Either list is [] when there is no file. */
export function codeReadyLists() {
  if (listCache) return listCache;
  const ids = (list) => (Array.isArray(list) ? list : []).map((e) => modelKey(typeof e === 'string' ? e : e?.id)).filter(Boolean);
  try {
    const raw = JSON.parse(readFileSync(new URL('../../providers/codeReady.json', import.meta.url), 'utf8'));
    listCache = { ready: ids(Array.isArray(raw) ? raw : raw?.models), notReady: ids(raw?.notReady) };
  } catch { listCache = { ready: [], notReady: [] }; }
  return listCache;
}
/** A model id as the lists compare it: lower case, no provider prefix, no ":free" style suffix. */
export const modelKey = (id) => String(id ?? '').toLowerCase().split('/').pop().replace(/:.*$/, '').trim();
export const normaliseModelId = modelKey; // the name the other pieces (D, F, H) import
/** Test hooks: forget the cached lists, or set them. */
export const resetCodeReadyCache = () => { listCache = undefined; };
export const setCodeReadyLists = (lists) => { listCache = lists; };

const SMALL_NAME = /(?:^|[-_/:. ])(nano|mini|tiny|lite|small|micro|e[24]b)(?:$|[-_/:. ])|(?:^|[^0-9.])(?:[1-9]|1[0-4]|2[0-9]|3[0-9])b(?:$|[^a-z0-9])/i;
/**
 * Three states: on the Code-ready list = false (the full tool set); on the not-ready list, or a name that says it is small (nano, mini, A3B-class) = true (the small profile);
 * a model nobody has tested and whose name says nothing = false (today's tool set).
 */
export function looksSmall(model) {
  const key = modelKey(model);
  if (!key) return false;
  const { ready, notReady } = codeReadyLists();
  if (ready.includes(key)) return false;
  if (notReady.includes(key)) return true;
  return SMALL_NAME.test(String(model).toLowerCase());
}

/** Should this reply get the small-model profile? (the model looks small, or it has failed 3 argument checks in this chat) */
export function smallProfile(ctx) {
  return looksSmall(ctx.model) || argFailures(ctx.chatId) >= FAILS_FOR_SMALL_PROFILE;
}

const describe = (def, extra) => ({ ...def, function: { ...def.function, description: `${def.function.description ?? ''}${extra}` } });

/**
 * @param {object[]} defs the reply's tool definitions @param {object} ctx
 * @returns {object[]} `defs` itself outside a folder chat; in one, a new list of copies (the ones passed in are never changed), each linked to this reply so checkArgs can count a chat's failed checks
 */
export function offeredTools(defs, ctx) {
  if (ctx?.workMode !== 'code' || !ctx.root) return defs;
  const typed = ctx.typed ?? [];
  const outside = pointsOutside(typed, ctx.root);
  const wantsArtifact = typed.some((t) => WORDS_FOR_ARTIFACT.test(String(t)));
  let changed = false;
  let list = [];
  for (const def of defs) {
    const name = def?.function?.name;
    if (PC_TOOL_NAMES.has(name) && !outside) { changed = true; continue; }
    if (ARTIFACT_TOOL_NAMES.has(name) && !wantsArtifact) { changed = true; continue; }
    if (USE_THIS[name] && typeof def.function?.description === 'string' && !def.function.description.includes(USE_THIS[name].trim())) { list.push(describe(def, USE_THIS[name])); changed = true; } else list.push(def);
  }
  if (smallProfile(ctx) && list.length > SMALL_PROFILE_MAX) {
    const byName = new Map(list.map((d) => [d?.function?.name, d]));
    const kept = SMALL_PROFILE_ORDER.filter((n) => byName.has(n)).slice(0, SMALL_PROFILE_MAX).map((n) => byName.get(n));
    if (kept.length) { list = kept; changed = true; }
  }
  void changed;
  return list.map((def) => registerCtx({ ...def }, ctx));
}

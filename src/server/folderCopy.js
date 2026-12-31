/**
 * R4: Bunny's earlier files, COPIED into the folder the person has just picked (the originals stay in Bunny).
 * What is copied comes only from Bunny's own records of what this chat made: Word, Excel and PowerPoint files made while the chat had no folder
 * (<data>/made/<chat>/, named by the server's own <id>.json records) and the latest stored version of each artifact of the chat (text only).
 * Nothing is walked, nothing the model typed is a path or an extension. Names are made here, by ONE strict function.
 */
import { createJsonFile, isObject } from './jsonFile.js';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { isSecretPath } from './harness/limits.js';

export const COPY_LIMITS = Object.freeze({ files: 50, bytes: 100 * 1024 * 1024, madeFile: 20 * 1024 * 1024, artifact: 2 * 1024 * 1024 });

/** The fixed reasons a file is skipped; each skipped file carries exactly one. */
export const SKIP = Object.freeze({
  large: 'Too large (over 20 MB for a file Bunny made, 2 MB for an artifact)',
  notPlain: 'Not a plain file (a link or something else)',
  secret: 'A secrets file, not copied',
  name: 'The name cannot be written as it is',
  readOnly: 'The folder is read-only',
  failed: 'The file could not be written',
  deny: 'A rule of yours says Bunny may not change files there',
  ask: 'A rule of yours asks before changes there, so it was not copied',
  changed: 'The file changed while it was copied, so the copy was removed',
  gone: 'The file is no longer in Bunny',
  unknownType: 'This kind of file is not copied',
});

const DEVICE_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/** The one strict name function (files and the subfolder). Never `.` or `..`, no separators, drive or UNC, `:`, control characters, device names, no leading dot, no trailing dot or space, at most 80. */
export function cleanName(text, fallback = 'file') {
  let t = String(text ?? '').normalize('NFC');
  t = t.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  if (DEVICE_NAMES.test(t.split('.')[0])) t = `${t}_`;
  t = t.slice(0, 80).replace(/[.\s]+$/, '');
  return t || fallback;
}

const LAUNCHER = new Set(['.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.wsf', '.hta', '.lnk', '.reg', '.exe', '.dll', '.msi', '.scr', '.sh', '.url', '.com', '.jar', '.js_']);
const SCRIPT_LANG = { powershell: '.ps1', ps1: '.ps1', pwsh: '.ps1', bat: '.bat', batch: '.bat', cmd: '.cmd', sh: '.sh', bash: '.sh', shell: '.sh', zsh: '.sh', vbs: '.vbs', vbscript: '.vbs' };
const CODE_EXT = { js: '.js', javascript: '.js', mjs: '.mjs', ts: '.ts', typescript: '.ts', tsx: '.tsx', jsx: '.jsx', py: '.py', python: '.py', css: '.css', sql: '.sql', html: '.html', md: '.md', markdown: '.md', json: '.json', csv: '.csv' };
const NEVER_UNDER_OWN_NAME = [/^agents\.md$/i, /^claude\.md$/i, /^gemini\.md$/i, /^\.cursorrules$/i, /^copilot-instructions\.md$/i, /^\.env/i, /^\.git/i, /^\.npmrc$/i, /^package\.json$/i, /^composer\.json$/i, /^makefile$/i, /^justfile$/i, /^rakefile$/i, /^build\.gradle$/i, /^pom\.xml$/i, /^\.vscode$/i, /^settings\.json$/i, /^tasks\.json$/i, /^launch\.json$/i, /^pre-commit$/i, /^post-commit$/i, /^pre-push$/i];

/** Name + extension from the fixed map; `.txt` added when the result would be a launcher, a script, an instruction file, a secret or a build script. Returns { name, note }. */
export function finalFileName(base, ext) {
  const clean = cleanName(base, 'file');
  let name = `${clean}${ext}`;
  let note = '';
  const e = ext.toLowerCase();
  if (LAUNCHER.has(e) || NEVER_UNDER_OWN_NAME.some((r) => r.test(name)) || isSecretPath(name) || /^\.?env\b/i.test(clean)) {
    name = `${name}.txt`;
    note = `${name} (saved as text so it cannot run)`;
  }
  return { name, note };
}

/** The extension an artifact is written with, from its kind and language. Never from anything the model typed as a name. */
export function artifactExtension(kind, language) {
  const lang = String(language ?? '').trim().toLowerCase();
  if (kind === 'html') return { ext: '.html', page: true };
  if (kind === 'markdown') return { ext: '.md' };
  if (SCRIPT_LANG[lang]) return { ext: SCRIPT_LANG[lang] };
  return { ext: CODE_EXT[lang] ?? '.txt' };
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const OFFICE = { '.docx': 'Word', '.xlsx': 'Excel', '.pptx': 'PowerPoint' };

/**
 * The list for one card, from Bunny's own records. Nothing is written. Each item: { key, kind: 'made'|'artifact', title, name, size, page?, note?, source }.
 * `skipped`: [{ name, reason }]. `items` is everything copyable, in a fixed order (made files, then artifacts); `batches(items)` cuts it by the caps.
 */
export async function planCopy({ dataDir, chatId, artifacts, copied = {} }) {
  const items = []; const skipped = [];
  const taken = new Set();
  const addName = (base, ext) => {
    let { name, note } = finalFileName(base, ext);
    let n = 2; const stem = name;
    while (taken.has(name.toLowerCase())) { name = stem.replace(/(\.[^.]*)?$/, (m) => ` (${n})${m}`); n += 1; }
    taken.add(name.toLowerCase());
    return { name, note: note ? note.replace(stem, name) : '' };
  };
  const madeDir = join(dataDir, 'made', chatId);
  const entries = await readdir(madeDir).catch(() => []);
  for (const f of entries.filter((n) => /^[a-f0-9-]{36}\.json$/.test(n)).sort()) {
    const id = f.slice(0, -5);
    let meta = null; try { meta = JSON.parse(await readFile(join(madeDir, f), 'utf8')); } catch { /* unreadable record */ }
    const file = entries.find((n) => n.startsWith(`${id}.`) && OFFICE[n.slice(id.length).toLowerCase()]);
    const shown = String(meta?.name ?? 'File').slice(0, 100);
    if (!file) { skipped.push({ name: shown, reason: SKIP.gone }); continue; }
    const ext = file.slice(id.length).toLowerCase();
    const abs = join(madeDir, file);
    const info = await lstat(abs).catch(() => null);
    if (!info) { skipped.push({ name: shown, reason: SKIP.gone }); continue; }
    if (!info.isFile() || info.isSymbolicLink()) { skipped.push({ name: shown, reason: SKIP.notPlain }); continue; }
    if (info.size > COPY_LIMITS.madeFile) { skipped.push({ name: shown, reason: SKIP.large }); continue; }
    const base = shown.replace(/\.[^.]*$/, '') || 'file';
    const nm = addName(base, ext);
    items.push({ key: `made:${id}`, kind: 'made', title: shown, name: nm.name, note: nm.note, size: info.size, source: { file: abs, size: info.size, mtimeMs: info.mtimeMs } });
  }
  for (const a of await artifacts.list({ sessionId: chatId })) {
    const full = await artifacts.get(a.id);
    const latest = full?.versions?.at(-1);
    if (!latest) continue;
    const content = String(latest.content ?? '');
    const bytes = Buffer.from(content, 'utf8');
    const { ext, page } = artifactExtension(full.kind, full.language);
    const called = full.givenName || full.title; // the person's own name wins
    const nm = addName(called, ext);
    if (bytes.length > COPY_LIMITS.artifact) { skipped.push({ name: nm.name, reason: SKIP.large }); continue; }
    items.push({ key: `artifact:${a.id}:${sha256(bytes).slice(0, 16)}`, kind: 'artifact', title: called, name: nm.name, note: nm.note, size: bytes.length, page: Boolean(page), source: { artifactId: a.id, sha: sha256(bytes) } });
  }
  const left = items.filter((i) => !copied[i.key]); // a version already copied is never copied twice
  return { items: left, skipped };
}

/** Cut a list into batches of at most the file and byte caps. */
export function batchesOf(items) {
  const out = []; let cur = []; let bytes = 0;
  for (const it of items) {
    if (cur.length && (cur.length >= COPY_LIMITS.files || bytes + it.size > COPY_LIMITS.bytes)) { out.push(cur); cur = []; bytes = 0; }
    cur.push(it); bytes += it.size;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** The card's view of a batch: names, sizes, the count and the total, and what could not be copied (the server fixes this when the card is made). */
export const describeBatch = (batch, skipped = [], { total = batch.length, more = false } = {}) => ({
  files: batch.map((i) => ({ name: i.name, size: i.size, page: i.page === true, note: i.note || '' })),
  count: batch.length, bytes: batch.reduce((n, i) => n + i.size, 0), skipped, ...(more ? { capped: true, shown: batch.length, total } : {}),
});

const inside = (root, p) => { const r = relative(resolve(root), resolve(p)); return r !== '' && !r.startsWith('..') && !isAbsolute(r); };

/** The recorded subfolder of this chat, if it is still a real directory (not a link or junction) inside the folder. */
export async function recordedSubfolder(root, rel) {
  if (!rel) return null;
  const abs = resolve(root, rel);
  if (!inside(root, abs)) return null;
  const info = await lstat(abs).catch(() => null);
  return info && info.isDirectory() && !info.isSymbolicLink() ? abs : null;
}

/** A NEW subfolder of `root` for this chat (never the top level; an existing folder is never reused). */
export async function newSubfolder(root, title) {
  const base = cleanName(title, 'Bunny files');
  for (let n = 1; n < 1000; n += 1) {
    const name = n === 1 ? base : `${base} (${n})`;
    const abs = resolve(root, name);
    if (!inside(root, abs)) throw new Error('The folder name is not safe.');
    if (await lstat(abs).then(() => true, () => false)) continue;
    await mkdir(abs); // not recursive: it must be new
    return abs;
  }
  throw new Error('No free folder name.');
}

/**
 * Copy one batch into `dir` (a subfolder inside `root`), through the chat's workspace (`workspace.writeNew`: protected paths, confinement, the checkpoint, exclusive create).
 * `judge(relPath)` returns 'deny' or 'ask' when a rule of the person's speaks. Returns { copied: [{ key, name, size, rel }], skipped: [{ name, reason }] }.
 */
export async function copyBatch({ batch, dir, root, workspace, artifacts, judge = () => null }) {
  const copied = []; const skipped = [];
  for (const it of batch) {
    const target = resolve(dir, it.name);
    if (!inside(dir, target)) { skipped.push({ name: it.name, reason: SKIP.name }); continue; }
    const rel = relative(root, target).replace(/\\/g, '/');
    const verdict = judge(rel);
    if (verdict === 'deny') { skipped.push({ name: it.name, reason: SKIP.deny }); continue; }
    if (verdict === 'ask') { skipped.push({ name: it.name, reason: SKIP.ask }); continue; }
    let bytes;
    try {
      if (it.kind === 'made') { // checked again now, from Bunny's own storage
        const info = await lstat(it.source.file).catch(() => null);
        if (!info) { skipped.push({ name: it.name, reason: SKIP.gone }); continue; }
        if (!info.isFile() || info.isSymbolicLink()) { skipped.push({ name: it.name, reason: SKIP.notPlain }); continue; }
        if (isSecretPath(it.source.file.slice(it.source.file.lastIndexOf('made')))) { skipped.push({ name: it.name, reason: SKIP.secret }); continue; }
        if (info.size > COPY_LIMITS.madeFile) { skipped.push({ name: it.name, reason: SKIP.large }); continue; }
        bytes = await readFile(it.source.file);
        if (info.size !== it.source.size || info.mtimeMs !== it.source.mtimeMs || bytes.length !== info.size) { skipped.push({ name: it.name, reason: SKIP.changed }); continue; }
      } else {
        const full = await artifacts.get(it.source.artifactId);
        bytes = Buffer.from(String(full?.versions?.at(-1)?.content ?? ''), 'utf8');
        if (!full) { skipped.push({ name: it.name, reason: SKIP.gone }); continue; }
        if (bytes.length > COPY_LIMITS.artifact) { skipped.push({ name: it.name, reason: SKIP.large }); continue; }
        if (sha256(bytes) !== it.source.sha) { skipped.push({ name: it.name, reason: SKIP.changed }); continue; }
      }
    } catch { skipped.push({ name: it.name, reason: SKIP.failed }); continue; }
    const want = sha256(bytes);
    let made = null;
    try {
      made = await workspace.writeNew(rel, bytes); // exclusive create; throws when the name is taken or refused
      const back = await readFile(made.abs);
      if (back.length !== bytes.length || sha256(back) !== want) { await rm(made.abs, { force: true }); skipped.push({ name: it.name, reason: SKIP.changed }); continue; }
      copied.push({ key: it.key, name: it.name, size: bytes.length, rel });
    } catch (err) {
      if (made?.abs) await rm(made.abs, { force: true }).catch(() => {});
      skipped.push({ name: it.name, reason: err?.code === 'EROFS' || err?.code === 'EACCES' || err?.code === 'EPERM' ? SKIP.readOnly : SKIP.failed });
    }
  }
  return { copied, skipped };
}

/** What was copied for each chat, in Bunny's own data: { subfolder, items: { key: rel } }. */
export function createCopyRecord({ dir }) {
  const file = (chatId) => join(dir, `${String(chatId).replace(/[^a-f0-9-]/g, '')}.json`);
  const disk = (chatId) => createJsonFile({ file: file(chatId), shape: (v) => isObject(v) && isObject(v.items), empty: () => ({ subfolder: null, items: {} }) });
  return {
    async get(chatId) { return disk(chatId).read(); },
    async set(chatId, record) { await mkdir(dir, { recursive: true }); await disk(chatId).write(record, 0); },
    async drop(chatId) { await rm(file(chatId), { force: true }); },
  };
}

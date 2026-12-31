/**
 * One way to read and write Bunny's own JSON files.
 *
 *   no file            a first start: the empty value
 *   damaged            (nothing in it, not JSON, or the wrong shape) kept as <name>.unreadable-<time>, then the empty value
 *   some bad entries   (lists that grant nothing, with `salvage`) copied to that name first, then the sound entries go on
 *   cannot be opened   tried again for about half a second, then the error: nothing is renamed or written
 *
 * A write goes to a temp file, is flushed to disk and renamed over the old one, so the file is always the old one or the new one.
 */
import * as nodeFs from 'node:fs/promises';
import * as nodeSync from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join, resolve, sep } from 'node:path';

const TRIES = 8;
const KEEP = 5;
const HELD = ['EPERM', 'EACCES', 'EBUSY']; // Windows, while another program has the file open: gone in milliseconds
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const pauseSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const queues = new Map(); // file -> the last write asked for

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isList = (v) => Array.isArray(v) && v.every(isObject);
/** For a list that grants nothing: the entries that are sound, and how many of how many were not. Null when there is nothing to carry on with. */
export function soundEntries(v) {
  if (!Array.isArray(v)) return null;
  const value = v.filter(isObject);
  return value.length ? { value, left: v.length - value.length, of: v.length } : null;
}

const two = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
const tempFor = (file) => `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;

async function retried(act, again) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await act(); } catch (err) {
      if (attempt >= TRIES || !again(err)) throw err;
      await pause(15 * (attempt + 1));
    }
  }
}
function retriedSync(act, again) {
  for (let attempt = 0; ; attempt += 1) {
    try { return act(); } catch (err) {
      if (attempt >= TRIES || !again(err)) throw err;
      pauseSync(15 * (attempt + 1));
    }
  }
}
const unread = (err) => err.code !== 'ENOENT';
const held = (err) => HELD.includes(err.code);

/** The names of the set-aside copies to remove: all but the newest five of this file. */
const old = (names, base) => names.filter((n) => n.startsWith(`${base}.unreadable-`)).sort().slice(0, -KEEP);

/**
 * @param {{ file: string, shape?: (value: any) => boolean, salvage?: (value: any) => ({ value: any, left: number, of: number } | null), empty?: () => any,
 *   onDamaged?: (info: { file: string, setAside: string, at: string, left?: number, of?: number }) => any, fs?: typeof nodeFs }} options
 */
export function createJsonFile({ file, shape = () => true, salvage = null, empty = () => null, onDamaged = () => {}, fs = nodeFs }) {
  const dir = dirname(file);
  const base = basename(file);

  const parsed = (text) => {
    try {
      const value = JSON.parse(text);
      return shape(value) ? { value } : null;
    } catch { return null; }
  };
  const asideName = (taken) => {
    const at = new Date();
    let name = `${base}.unreadable-${stamp(at)}`;
    for (let n = 2; taken.includes(name); n += 1) name = `${base}.unreadable-${stamp(at)}-${n}`;
    return { file: base, setAside: name, at: at.toISOString() };
  };

  /** The copy is written, flushed and compared before anything may save over the file; it never replaces an earlier copy. */
  async function keepCopy(name) {
    const target = join(dir, name);
    const bytes = await retried(() => fs.readFile(file), unread);
    const handle = await fs.open(target, 'wx');
    try {
      try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
      if (!Buffer.from(bytes).equals(Buffer.from(await retried(() => fs.readFile(target), unread)))) throw Object.assign(new Error('The copy does not match'), { code: 'copy.mismatch' });
    } catch (err) {
      await fs.rm(target, { force: true }).catch(() => {});
      throw err;
    }
  }
  const prune = async () => { for (const name of old(await fs.readdir(dir).catch(() => []), base)) await fs.rm(join(dir, name), { force: true }).catch(() => {}); };

  async function read() {
    let text;
    try { text = await retried(() => fs.readFile(file, 'utf8'), unread); } catch (err) {
      if (err.code === 'ENOENT') return empty();
      throw err;
    }
    const good = parsed(text);
    if (good) return good.value;
    const info = asideName(await fs.readdir(dir).catch(() => []));
    let part = null;
    try { part = salvage?.(JSON.parse(text)) ?? null; } catch { /* not JSON: the whole file is damaged */ }
    if (part && shape(part.value)) {
      await keepCopy(info.setAside); // throws: nothing is written
      await Promise.resolve(onDamaged({ ...info, left: part.left, of: part.of })).catch(() => {});
      await write(part.value).catch((err) => logOnce(base, err)); // otherwise the next read finds it again and copies again
      await prune();
      return part.value;
    }
    await Promise.resolve(onDamaged(info)).catch(() => {}); // told first: a stop between the two must not lose the word
    // if it cannot be moved, this throws: nothing may be written over it
    await retried(() => fs.rename(file, join(dir, info.setAside)), held).catch((err) => { if (err.code !== 'ENOENT') throw err; });
    await prune();
    return empty();
  }

  /** The text is made now, and written after whatever was asked before it. */
  function write(value, indent = 2) {
    return writeText(JSON.stringify(value, null, indent));
  }
  function writeText(text) {
    const run = async () => {
      const temp = tempFor(file);
      try {
        const handle = await fs.open(temp, 'wx');
        try {
          await handle.writeFile(text, 'utf8');
          await handle.sync();
        } finally { await handle.close(); }
        await retried(() => fs.rename(temp, file), held);
      } catch (err) {
        await fs.rm(temp, { force: true }).catch(() => {});
        throw err;
      }
    };
    const done = (queues.get(file) ?? Promise.resolve()).then(run, run);
    queues.set(file, done.catch(() => {}));
    return done;
  }

  /** The same, for the desktop's own settings, which are read before the window exists. */
  function readSync() {
    let text;
    try { text = retriedSync(() => nodeSync.readFileSync(file, 'utf8'), unread); } catch (err) {
      if (err.code === 'ENOENT') return empty();
      throw err;
    }
    const good = parsed(text);
    if (good) return good.value;
    const names = () => { try { return nodeSync.readdirSync(dir); } catch { return []; } };
    const info = asideName(names());
    try { onDamaged(info); } catch { /* the word is lost, the file is not */ }
    retriedSync(() => nodeSync.renameSync(file, join(dir, info.setAside)), held);
    for (const name of old(names(), base)) { try { nodeSync.rmSync(join(dir, name), { force: true }); } catch { /* next time */ } }
    return empty();
  }

  function writeSync(value) {
    nodeSync.mkdirSync(dir, { recursive: true });
    const temp = tempFor(file);
    try {
      nodeSync.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', flush: true });
      retriedSync(() => nodeSync.renameSync(temp, file), held);
    } catch (err) {
      try { nodeSync.rmSync(temp, { force: true }); } catch { /* a stray temp file is ignored */ }
      throw err;
    }
  }

  return { read, write, writeText, readSync, writeSync };
}

/**
 * For a file that decides what Bunny may do or where it connects. A damaged one is left where it is (so it is still damaged after a restart), a copy
 * is made once for each distinct content, and nothing writes over it except the person's choice (`replace`). A sound one is also kept as
 * <name>.lastgood: a way back, not a protection.
 *
 * read() gives { state: 'ok', value } | { state: 'missing' } | { state: 'damaged', kept } | { state: 'held' } (cannot be opened: try again later).
 */
export function createGuardedFile({ file, shape, fs = nodeFs }) {
  const dir = dirname(file);
  const base = basename(file);
  const goodFile = `${file}.lastgood`;
  const disk = createJsonFile({ file, fs });
  const goodDisk = createJsonFile({ file: goodFile, fs });
  let kept = false; // the damaged content now on disk has a copy
  let damaged = false;

  const sound = (text) => {
    try {
      const value = JSON.parse(text);
      return shape(value) ? { value } : null;
    } catch { return null; }
  };
  const bytesOf = (path) => retried(() => fs.readFile(path), unread);
  // failing to keep the good copy never stops anything
  const keepGood = async (now) => {
    const had = await fs.readFile(goodFile, 'utf8').catch(() => null);
    if (had !== now) await goodDisk.writeText(now).catch((err) => logOnce(`${base} good copy`, err));
  };

  async function copyOnce() {
    try {
      const bytes = Buffer.from(await bytesOf(file));
      const names = (await fs.readdir(dir)).filter((n) => n.startsWith(`${base}.unreadable-`)).sort();
      for (const name of names) if (Buffer.from(await bytesOf(join(dir, name))).equals(bytes)) return true;
      let name = `${base}.unreadable-${stamp(new Date())}`;
      for (let n = 2; names.includes(name); n += 1) name = `${name.replace(/-\d$/, '')}-${n}`;
      const target = join(dir, name);
      const handle = await fs.open(target, 'wx');
      try {
        try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
      } catch (err) {
        await fs.rm(target, { force: true }).catch(() => {});
        throw err;
      }
      for (const n of old(await fs.readdir(dir), base)) await fs.rm(join(dir, n), { force: true }).catch(() => {});
      return true;
    } catch (err) {
      logOnce(`${base} copy`, err);
      return false;
    }
  }

  async function read({ once = false } = {}) {
    let text;
    try { text = await retried(() => fs.readFile(file, 'utf8'), once ? () => false : unread); } catch (err) {
      if (err.code === 'ENOENT') { damaged = false; return { state: 'missing' }; }
      return { state: 'held' };
    }
    const good = sound(text);
    if (good) {
      damaged = false;
      await keepGood(text);
      return { state: 'ok', value: good.value };
    }
    damaged = true;
    kept = await copyOnce();
    return { state: 'damaged', kept };
  }

  /** The last good copy, or null: { value, at }. */
  async function lastGood() {
    try {
      const good = sound(await fs.readFile(goodFile, 'utf8'));
      return good ? { value: good.value, at: (await fs.stat(goodFile)).mtime.toISOString() } : null;
    } catch { return null; }
  }

  async function write(value) {
    await disk.write(value);
    await keepGood(JSON.stringify(value, null, 2));
  }

  /** The person's choice. Without a copy of the damaged file it is refused, unless they said a second time that it may be lost. */
  async function replace(value, { loseOld = false } = {}) {
    if (damaged && !kept && !loseOld) kept = await copyOnce();
    if (damaged && !kept && !loseOld) throw Object.assign(new Error('The old file could not be kept.'), { code: 'recovery.noCopy' });
    await write(value);
    damaged = false;
  }

  return { read, lastGood, write, replace };
}

/**
 * A store that keeps its file in memory: one read, shared by everyone who asks; a read that failed is tried again by the next call; and after a
 * failed write the memory is forgotten, so nothing that was never saved is shown. `take(value)` puts what was read into the store.
 */
export function heldJson(disk, take) {
  let loading = null;
  const forget = () => { loading = null; };
  return {
    load: () => (loading ??= disk.read().then(take).catch((err) => { forget(); throw err; })),
    save: (value, indent) => disk.write(value, indent).catch((err) => { forget(); throw err; }),
  };
}

const said = new Set();
/** One log line for each kind of quiet failure per launch. */
export function logOnce(kind, err) {
  if (said.has(kind)) return;
  said.add(kind);
  console.warn(`${kind}: its file could not be read or written (${err?.code ?? 'error'})`);
}

/** What the person has not yet been told about files that were set aside. Kept on disk until closed, and in memory if that cannot be written. */
export function createStoreNotices({ file }) {
  const disk = createJsonFile({ file, shape: isList, empty: () => [] });
  let rows = [];
  let writable = true;
  let loading = null;
  const load = () => (loading ??= disk.read().then((saved) => { rows = saved.concat(rows); }, () => { writable = false; }));
  const save = async () => { if (writable) await disk.write(rows).catch(() => {}); };
  return {
    async add(row) { await load(); rows = [...rows.filter((r) => r.setAside !== row.setAside), row]; await save(); },
    async list() { await load(); return [...rows]; },
    async seen() { await load(); rows = []; await save(); },
  };
}

/**
 * A save of Bunny's own that failed, in words that may be shown and sent to a model: the system's text holds the path, and the path the account name.
 * Only for files under `ownDir`: an error about the person's own files stays as it is. A chat's own copy of a project (ownDir/worktrees) is the person's.
 */
export function plainSaveError(err, ownDir) {
  const low = (path) => resolve(path).toLowerCase();
  const under = (path, dir) => `${low(path)}${sep}`.startsWith(`${low(dir)}${sep}`); // the folder itself or anything below it
  const inside = (path) => typeof path === 'string' && under(path, ownDir) && !under(path, join(ownDir, 'worktrees'));
  if (!err?.syscall || err.code === 'ENOENT' || !(inside(err.path) || inside(err.dest))) return err;
  console.warn(`not saved: ${err.message}`);
  return Object.assign(new Error('This could not be saved. Check that the disk has room.'), { code: 'bunny.notSaved' });
}

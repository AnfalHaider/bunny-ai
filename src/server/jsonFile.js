/**
 * One way to read and write Bunny's own JSON files.
 *
 *   no file            a first start: the empty value
 *   damaged            (nothing in it, not JSON, or the wrong shape) kept as <name>.unreadable-<time>, then the empty value
 *   cannot be opened   tried again for about half a second, then the error: nothing is renamed or written
 *
 * A write goes to a temp file, is flushed to disk and renamed over the old one, so the file is always the old one or the new one.
 */
import * as nodeFs from 'node:fs/promises';
import * as nodeSync from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';

const TRIES = 8;
const KEEP = 5;
const HELD = ['EPERM', 'EACCES', 'EBUSY']; // Windows, while another program has the file open: gone in milliseconds
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const pauseSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const queues = new Map(); // file -> the last write asked for

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isList = (v) => Array.isArray(v) && v.every(isObject);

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
 * @param {{ file: string, shape?: (value: any) => boolean, empty?: () => any, onDamaged?: (info: { file: string, setAside: string, at: string }) => any, fs?: typeof nodeFs }} options
 */
export function createJsonFile({ file, shape = () => true, empty = () => null, onDamaged = () => {}, fs = nodeFs }) {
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

  async function read() {
    let text;
    try { text = await retried(() => fs.readFile(file, 'utf8'), unread); } catch (err) {
      if (err.code === 'ENOENT') return empty();
      throw err;
    }
    const good = parsed(text);
    if (good) return good.value;
    const info = asideName(await fs.readdir(dir).catch(() => []));
    await Promise.resolve(onDamaged(info)).catch(() => {}); // told first: a stop between the two must not lose the word
    // if it cannot be moved, this throws: nothing may be written over it
    await retried(() => fs.rename(file, join(dir, info.setAside)), held).catch((err) => { if (err.code !== 'ENOENT') throw err; });
    for (const name of old(await fs.readdir(dir).catch(() => []), base)) await fs.rm(join(dir, name), { force: true }).catch(() => {});
    return empty();
  }

  /** The text is made now, and written after whatever was asked before it. */
  function write(value, indent = 2) {
    const text = JSON.stringify(value, null, indent);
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

  return { read, write, readSync, writeSync };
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
  console.warn(`${kind}: not saved (${err?.code ?? 'error'})`);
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

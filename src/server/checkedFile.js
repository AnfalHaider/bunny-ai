/**
 * Reading and writing through an open handle that has been checked: the file is opened first (never truncating), then the handle is proved to be
 * the file the path now resolves to, and everything after that goes through the handle.
 */
import { mkdir, open, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { LINKED } from './linked.js';

export const SWAPPED = 'This file changed while Bunny was opening it, so nothing was read or written.';
/** The undo store does not copy a file larger than this, so there is no point reading it for undo. */
const UNDO_MAX = 5 * 1024 * 1024;

/**
 * Is the open handle the file that `abs` resolves to, with one name, at a place `allowed` accepts? `allowed(real)` throws its own words.
 * Ids are compared as BigInt: they can be larger than a plain number holds. `linkedOk(real)` says where a second name is accepted.
 */
async function prove(handle, abs, allowed, linkedOk) {
  const real = await realpath(abs).catch(() => { throw new Error(SWAPPED); });
  await allowed(real);
  const [held, there] = await Promise.all([handle.stat({ bigint: true }), stat(real, { bigint: true }).catch(() => null)]);
  if (!there || held.dev !== there.dev || held.ino !== there.ino) throw new Error(SWAPPED);
  if (held.nlink > 1n && !linkedOk?.(real)) throw new Error(LINKED);
}

/** The bytes of the file at `abs`. With `max`, a larger file is refused by the open file's own size before anything is read, and no more than that size is read. */
export async function readChecked(abs, { allowed, linkedOk, max = null } = {}) {
  const handle = await open(abs, 'r');
  try {
    await prove(handle, abs, allowed, linkedOk);
    if (max === null) return await handle.readFile();
    const { size } = await handle.stat();
    if (size > max) throw new Error(`The file is ${Math.ceil(size / 1048576)} MB, too large to read (the limit is ${Math.floor(max / 1048576)} MB).`);
    const data = Buffer.alloc(size);
    let at = 0;
    for (let n = 1; n && at < size; at += n) n = (await handle.read(data, at, size - at, at)).bytesRead;
    return data.subarray(0, at);
  } finally { await handle.close(); }
}

/**
 * The file at `abs`, held open for one change: an existing one, or a new one made empty. `run(file)` gets { existed, size, read(), save(bytes) };
 * `before(abs, { existed, data | skipped })` keeps the undo copy, taken from the same handle, and nothing is written if it fails.
 * A file made and then refused is left empty, never deleted by path.
 */
export async function withFile(abs, { allowed, before, create = true }, run) {
  let handle; let existed = true;
  try { handle = await open(abs, 'r+'); } catch (err) {
    if (err?.code !== 'ENOENT' || !create) throw err;
    await mkdir(dirname(abs), { recursive: true });
    // Made at the folder's resolved path, checked first: a change to the written path afterwards cannot move the new file.
    const at = join(await realpath(dirname(abs)), basename(abs));
    await allowed(at);
    handle = await open(at, 'wx+');
    existed = false;
  }
  try {
    await prove(handle, abs, allowed);
    const size = (await handle.stat()).size;
    let data = null;
    const read = async () => {
      if (data) return data;
      data = Buffer.alloc(size);
      for (let at = 0; at < size;) {
        const { bytesRead } = await handle.read(data, at, size - at, at);
        if (!bytesRead) { data = data.subarray(0, at); break; }
        at += bytesRead;
      }
      return data;
    };
    const save = async (bytes) => {
      if (before) await before(abs, !existed ? { existed } : size > UNDO_MAX ? { existed, skipped: true } : { existed, data: await read() });
      await handle.truncate(0);
      for (let at = 0; at < bytes.length;) at += (await handle.write(bytes, at, bytes.length - at, at)).bytesWritten;
    };
    return await run({ existed, size, read, save });
  } finally { await handle.close(); }
}

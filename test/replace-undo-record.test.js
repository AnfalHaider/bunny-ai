/** Replacing across files writes its undo record once, with every copy, before the first file is changed. Invented files. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, open, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCheckpoints } from '../src/server/checkpoints.js';
import { createWorkspace } from '../src/server/workspace.js';

async function world(t, { between = null } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-undo1-'))); t.after(() => rm(dir, { recursive: true, force: true }));
  const data = await realpath(await mkdtemp(join(tmpdir(), 'bunny-undo2-'))); t.after(() => rm(data, { recursive: true, force: true }));
  for (const n of ['a.txt', 'b.txt', 'c.txt']) await writeFile(join(dir, n), 'old\n');
  const id = '00000000-0000-0000-0000-000000000001';
  const cp = createCheckpoints({ dir: data }).begin(id, dir);
  const record = async () => { try { const [f] = await readdir(join(data, id)); return JSON.parse(await readFile(join(data, id, f), 'utf8')).files.map((x) => x.path.slice(dir.length + 1)).sort(); } catch { return []; } };
  const atWrite = [];
  const beforeWrite = async (abs, known, opts) => {
    if (!opts?.later) { atWrite.push(await record()); await between?.(dir, abs); }
    return cp.capture(abs, known, opts);
  };
  beforeWrite.flush = () => cp.flush();
  beforeWrite.forget = (abs) => cp.forget(abs);
  const ws = createWorkspace(dir, { beforeWrite });
  return { dir, ws, cp, record, atWrite };
}

test('every copy is on disk before the first file is changed', async (t) => {
  const w = await world(t);
  await w.ws.applyReplace(await w.ws.previewReplace({ find: 'old', replace: 'new' }));
  assert.deepEqual(w.atWrite[0], ['a.txt', 'b.txt', 'c.txt']);
  await w.cp.finish();
  assert.deepEqual(await w.record(), ['a.txt', 'b.txt', 'c.txt']);
});

test('a file that changed after its copy was taken is left out of the record, so Undo cannot put old text over it', async (t) => {
  const w = await world(t, { between: async (dir, abs) => { if (abs.endsWith('a.txt')) await writeFile(join(dir, 'b.txt'), 'someone else\n'); } });
  const out = await w.ws.applyReplace(await w.ws.previewReplace({ find: 'old', replace: 'new' }));
  assert.deepEqual(out.changed.map((f) => f.path), ['a.txt', 'c.txt']);
  await w.cp.finish();
  assert.deepEqual(await w.record(), ['a.txt', 'c.txt']);
});

test('when every file changed after the list, no record is left behind for Undo', async (t) => {
  const w = await world(t, { between: async (dir) => { for (const n of ['a.txt', 'b.txt', 'c.txt']) await writeFile(join(dir, n), 'someone else\n'); } });
  const list = await w.ws.previewReplace({ find: 'old', replace: 'new' });
  // the copies are taken from the files as listed, then all three change before the first write
  const flush = w.cp.flush; let once = false;
  w.cp.flush = async () => { await flush(); if (!once) { once = true; for (const n of ['a.txt', 'b.txt', 'c.txt']) await writeFile(join(w.dir, n), 'someone else\n'); } };
  const out = await w.ws.applyReplace(list);
  assert.deepEqual(out.changed, []);
  assert.deepEqual(await w.record(), [], 'before the reply ends');
  await w.cp.finish();
  assert.deepEqual(await w.record(), [], 'after it');
});

/** Makes one call on the open file fail, the way a full or failing disk would. */
async function failing(t, methods) {
  const h = await open(join(tmpdir(), `bunny-proto-${process.pid}`), 'w'); const proto = Object.getPrototypeOf(h); await h.close();
  const real = Object.fromEntries(Object.keys(methods).map((k) => [k, proto[k]]));
  const undo = () => Object.assign(proto, real);
  t.after(undo);
  for (const [k, make] of Object.entries(methods)) proto[k] = make(real[k]);
  return undo;
}
async function failedWrite(t, methods) {
  const w = await world(t);
  const list = await w.ws.previewReplace({ find: 'old', replace: 'new', only: 'a.txt' });
  const undo = await failing(t, methods);
  const out = await w.ws.applyReplace(list);
  undo();
  assert.deepEqual(out.skipped.map((s) => s.why), ['could not be written']);
  await w.cp.finish();
  return w.record();
}
const broken = () => async () => { throw new Error('the disk said no'); };

test('a write that failed and left the file as it was keeps no copy', async (t) => {
  assert.deepEqual(await failedWrite(t, { truncate: broken }), []);
});
test('a write that failed half-way keeps the copy', async (t) => {
  assert.deepEqual(await failedWrite(t, { write: broken }), ['a.txt']);
});
test('when the file cannot be read after a failed write, the copy is kept', async (t) => {
  let failed = false;
  assert.deepEqual(await failedWrite(t, { truncate: () => async () => { failed = true; throw new Error('no'); }, read: (real) => function read(...a) { if (failed) return Promise.reject(new Error('unreadable')); return real.apply(this, a); } }), ['a.txt']);
});

/** Writes and reads through a checked handle: linked folders inside the project keep working, and an undo copy that fails leaves the file as it was. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function world(t, opts) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-held-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  await mkdir(join(dir, 'packages', 'a'), { recursive: true });
  await writeFile(join(dir, 'packages', 'a', 'f.txt'), 'old content that is long\n');
  await symlink(join(dir, 'packages', 'a'), join(dir, 'linked'), 'junction');
  return { dir, ws: createWorkspace(dir, opts) };
}

test('a linked folder inside the project is read, edited and written into', async (t) => {
  const { dir, ws } = await world(t);
  assert.match(await ws.run('read_file', { path: 'linked/f.txt' }), /old content/);
  await ws.run('write_file', { path: 'linked/f.txt', content: 'short\n' });
  await ws.run('edit_file', { path: 'linked/f.txt', old_text: 'short', new_text: 'new' });
  await ws.run('write_file', { path: 'linked/made/n.txt', content: 'n\n' });
  assert.equal(await readFile(join(dir, 'packages', 'a', 'f.txt'), 'utf8'), 'new\n');
  assert.equal(await readFile(join(dir, 'packages', 'a', 'made', 'n.txt'), 'utf8'), 'n\n');
});

test('the undo copy is what the file held, and a failed copy leaves the file as it was', async (t) => {
  const seen = [];
  let fail = false;
  const { dir, ws } = await world(t, { beforeWrite: async (abs, known) => { if (fail) throw new Error('disk full'); seen.push(known.existed ? known.data.toString() : null); } });
  await ws.run('write_file', { path: 'packages/a/f.txt', content: 'x\n' });
  await ws.run('write_file', { path: 'other.txt', content: 'y\n' });
  assert.deepEqual(seen, ['old content that is long\n', null]);
  fail = true;
  await assert.rejects(ws.run('append_file', { path: 'other.txt', text: 'z' }), /disk full/);
  assert.equal(await readFile(join(dir, 'other.txt'), 'utf8'), 'y\n');
});

test('a new file at a path closed for reading is still written; reading it is refused', async (t) => {
  const { dir, ws } = await world(t, { hidden: (rel) => rel.startsWith('closed') });
  await ws.run('write_file', { path: 'closed.txt', content: 'n\n' });
  assert.equal(await readFile(join(dir, 'closed.txt'), 'utf8'), 'n\n');
  await assert.rejects(ws.run('read_file', { path: 'closed.txt' }), /closed to Bunny/);
});

test('a folder that changes between the check and the read gives nothing from outside', async (t) => {
  const { rmdirSync, symlinkSync } = await import('node:fs');
  const out = await realpath(await mkdtemp(join(tmpdir(), 'bunny-heldout-'))); t.after(() => rm(out, { recursive: true, force: true }));
  await writeFile(join(out, 'f.txt'), 'OUTSIDE-TEXT\n');
  for (const hidden of [undefined, () => false]) {
    let changed = false;
    const { dir } = await world(t);
    const readLog = { get: () => undefined, set: () => { rmdirSync(join(dir, 'linked')); symlinkSync(out, join(dir, 'linked'), 'junction'); changed = true; } };
    const got = await createWorkspace(dir, { readLog, hidden }).run('read_file', { path: 'linked/f.txt' }).then(String, (e) => e.message);
    assert.equal(changed, true, 'the change happened between the check and the read');
    assert.doesNotMatch(got, /OUTSIDE-TEXT/);
  }
});

/** A linked file in a package folder may be read with read_file and nothing else; every other linked file stays closed. Invented folders only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

const MARK = 'OUTSIDE-MARKER';
async function world(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-store-')));
  const out = await realpath(await mkdtemp(join(tmpdir(), 'bunny-storeout-')));
  t.after(async () => { for (const d of [dir, out]) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const put = async (at, name = 'f.txt') => {
    await writeFile(join(out, `${at.replace(/\//g, '_')}-${name}`), `${MARK}\n`);
    await mkdir(join(dir, at), { recursive: true });
    await link(join(out, `${at.replace(/\//g, '_')}-${name}`), join(dir, at, name));
  };
  await writeFile(join(dir, 'package.json'), '{}');
  await put('node_modules/x', 'index.js');
  await put('node_modules/x', '.env');
  await put('plain');
  await put('bare/node_modules/y');
  const ws = createWorkspace(dir);
  const said = (name, args) => ws.run(name, args).then((r) => String(r), (e) => e.message);
  return { dir, said };
}

test('read_file opens a linked file under node_modules beside a package.json', async (t) => {
  const w = await world(t);
  assert.match(await w.said('read_file', { path: 'node_modules/x/index.js' }), new RegExp(MARK));
});

test('any other linked file, or a secrets file there, is refused, and the words say what to do', async (t) => {
  const w = await world(t);
  for (const path of ['plain/f.txt', 'bare/node_modules/y/f.txt', 'node_modules/x/.env']) {
    const out = await w.said('read_file', { path });
    assert.match(out, /linked to another name[\s\S]*attach or paste/, path);
    assert.doesNotMatch(out, new RegExp(MARK), path);
  }
});

test('nothing changes a linked file under node_modules, and no answer or search shows its text', async (t) => {
  const w = await world(t);
  const path = 'node_modules/x/index.js';
  for (const [name, args] of [['write_file', { path, content: 'z' }], ['edit_file', { path, old_text: 'nothing', new_text: 'z' }], ['multi_edit', { path, edits: [{ old_text: 'a', new_text: 'z' }] }], ['append_file', { path, text: 'z' }]]) {
    const out = await w.said(name, args);
    assert.match(out, /linked to another name/, name);
    assert.doesNotMatch(out, new RegExp(MARK), name);
  }
  assert.equal(await readFile(join(w.dir, path), 'utf8'), `${MARK}\n`);
  const found = await w.said('search_files', { query: MARK, path: 'plain' });
  assert.match(found, /1 file was left out because it is linked to another name\./);
  assert.doesNotMatch(found, new RegExp(`f\\.txt:1`));
});

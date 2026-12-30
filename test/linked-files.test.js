/** A file that also has a second name is not changed and none of its text is shown. Invented files only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { overwriteGate } from '../src/server/harness/overwrite.js';

const MARK = 'OUTSIDE-MARKER';
const WORDS = /This file is linked to another name, possibly outside this project, so Bunny will not change it or show its text\. To see its text, ask the person to attach or paste it; to change it, they can do it in a terminal, or ask for a new file with a different name\./;

async function world(t) {
  const outer = await realpath(await mkdtemp(join(tmpdir(), 'bunny-ln-')));
  t.after(() => rm(outer, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const dir = join(outer, 'work');
  await mkdir(join(dir, 'pkg'), { recursive: true });
  await writeFile(join(outer, 'away.txt'), `${MARK} alpha\n`);
  await link(join(outer, 'away.txt'), join(dir, 'linked.txt'));
  await link(join(outer, 'away.txt'), join(dir, 'AGENTS.md'));
  await writeFile(join(dir, 'pkg', 'one.js'), 'const both = 1;\n'); // both names inside, as a package store makes them
  await link(join(dir, 'pkg', 'one.js'), join(dir, 'pkg', 'two.js'));
  await writeFile(join(dir, 'plain.txt'), 'alpha plain\n');
  return { outer, dir, ws: createWorkspace(dir) };
}
const said = (ws, name, args) => ws.run(name, args).then((r) => String(r), (e) => e.message);

test('every tool that would change or read a linked file refuses it in fixed words, and no text of it is shown', async (t) => {
  const { outer, dir, ws } = await world(t);
  const calls = [
    ['write_file', { path: 'linked.txt', content: 'x' }], ['edit_file', { path: 'linked.txt', old_text: 'no such text', new_text: 'x' }],
    ['multi_edit', { path: 'linked.txt', edits: [{ old_text: 'alpha', new_text: 'x' }] }], ['append_file', { path: 'linked.txt', text: 'x' }],
    ['read_file', { path: 'linked.txt' }], ['search_files', { query: 'alpha', path: 'linked.txt' }], ['edit_file', { path: 'pkg/one.js', old_text: 'both', new_text: 'x' }],
  ];
  for (const [name, args] of calls) {
    const out = await said(ws, name, args);
    assert.match(out, WORDS, `${name}: ${out}`);
    assert.ok(!out.includes(MARK), name);
  }
  assert.equal(await readFile(join(outer, 'away.txt'), 'utf8'), `${MARK} alpha\n`);
  assert.equal(await readFile(join(dir, 'pkg', 'two.js'), 'utf8'), 'const both = 1;\n');
  assert.match(String(await ws.refusal('write_file', { path: 'linked.txt' })), WORDS, 'said before any card');
});

test('a search of the folder leaves linked files out, and the harness gets no text of them', async (t) => {
  const { dir, ws } = await world(t);
  const found = await said(ws, 'search_files', { query: 'alpha' });
  assert.match(found, /plain\.txt/);
  assert.ok(!found.includes(MARK) && !found.includes('linked.txt'), found);
  assert.equal(ws.canRead('linked.txt'), false);
  assert.equal(ws.canRead('plain.txt'), true);
  const gate = overwriteGate({ workMode: 'code', root: dir, state: { b: {} } }, 'write_file', { path: 'linked.txt', content: 'x' });
  assert.equal(gate, null, 'the whole-file guard does not quote it');
});

test('an ordinary file is changed as before', async (t) => {
  const { dir, ws } = await world(t);
  await ws.run('edit_file', { path: 'plain.txt', old_text: 'alpha', new_text: 'beta' });
  await ws.run('write_file', { path: 'new.txt', content: 'n\n' });
  assert.equal(await readFile(join(dir, 'plain.txt'), 'utf8'), 'beta plain\n');
});

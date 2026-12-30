/** What read_file and search_files say when there is nothing to show, and what a search leaves out. Invented files only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

async function world(t, files) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-read-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [name, body] of Object.entries(files)) { await mkdir(join(dir, name, '..'), { recursive: true }); await writeFile(join(dir, name), body); }
  return { dir, ws: createWorkspace(dir) };
}
const said = (ws, name, args) => ws.run(name, args).then((r) => String(r), (e) => e.message);

test('reading past the end says how many lines there are', async (t) => {
  const { ws } = await world(t, { 'a.txt': 'one\ntwo\n' });
  assert.equal(await said(ws, 'read_file', { path: 'a.txt', start_line: 9 }), 'a.txt has 2 lines; there is nothing at line 9.');
  assert.match(await said(ws, 'read_file', { path: 'a.txt', start_line: 2 }), /two/);
});

test('a missing file is said plainly, with names like it and no full path', async (t) => {
  const { dir, ws } = await world(t, { 'src/settings.js': 'x', 'src/other.js': 'x' });
  const out = await said(ws, 'read_file', { path: 'src/setting.js' });
  assert.equal(out, 'There is no file or folder "src/setting.js" here. Did you mean: src/settings.js?');
  const none = await said(ws, 'edit_file', { path: 'nothing/at/all.txt', old_text: 'a', new_text: 'b' });
  assert.equal(none, 'There is no file or folder "nothing/at/all.txt" here.');
  assert.ok(!out.includes(dir) && !none.includes(dir));
});

test('a binary file is named as one, not printed', async (t) => {
  const { ws } = await world(t, { 'blob.bin': Buffer.from([1, 2, 0, 3, 4, 65, 66, 67]) });
  const out = await said(ws, 'read_file', { path: 'blob.bin' });
  assert.equal(out, 'blob.bin is a binary file (8 bytes), so it is not shown.');
});

test('a search names the files too big to search', async (t) => {
  const { ws } = await world(t, { 'big.log': `needle\n${'x'.repeat(1_100_000)}`, 'a.txt': 'needle\n' });
  const out = await said(ws, 'search_files', { query: 'needle' });
  assert.match(out, /a\.txt:1: needle/);
  assert.match(out, /Not searched \(over 1 MB\): big\.log/);
  assert.match(await said(ws, 'search_files', { query: 'zzz' }), /No matches[\s\S]*Not searched \(over 1 MB\): big\.log/);
});

test('a match far along a line is shown, not the start of the line', async (t) => {
  const { ws } = await world(t, { 'm.js': `${'a'.repeat(900)} needle ${'b'.repeat(900)}\n` });
  const out = await said(ws, 'search_files', { query: 'needle' });
  assert.match(out, /m\.js:1: ….*needle.*…/);
  assert.ok(out.length < 320, `${out.length}`);
});

test('a suggestion never names a secrets file, a file a rule hides, or anything behind a link out of the folder', async (t) => {
  const { dir } = await world(t, { '.env': 'x', 'hidden.txt': 'x' });
  const out = await realpath(await mkdtemp(join(tmpdir(), 'bunny-readout-'))); t.after(() => rm(out, { recursive: true, force: true }));
  await writeFile(join(out, 'target.txt'), 'x');
  await symlink(out, join(dir, 'away'), 'junction');
  const ws = createWorkspace(dir, { hidden: (rel) => rel === 'hidden.txt' });
  for (const path of ['.en', 'hidde.txt', 'away/targe.txt']) assert.doesNotMatch(await said(ws, 'read_file', { path }), /Did you mean/, path);
});

test('a file over 20 MB is not read in order to change it', async (t) => {
  const { ws } = await world(t, { 'huge.txt': Buffer.alloc(20_000_001, 0x61) });
  for (const [name, args] of [['write_file', { content: 'x' }], ['edit_file', { old_text: 'a', new_text: 'b' }], ['append_file', { text: 'x' }]]) {
    assert.equal(await said(ws, name, { path: 'huge.txt', ...args }), 'This file is over 20 MB, so I have not changed it.', name);
  }
});

/** Names Windows keeps for devices are not used, to read or to write. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';

const WORDS = /reserved by Windows.*so Bunny will not use it\. Choose another file name\./;
async function world(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-dev-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  await writeFile(join(dir, 'ok.txt'), 'INSIDE\n');
  return { dir, ws: createWorkspace(dir) };
}
const said = (ws, name, args) => ws.run(name, args).then((r) => String(r), (e) => e.message);

test('a device name is refused bare, with an extension, with trailing dots or spaces, in any folder and any case', async (t) => {
  const { dir, ws } = await world(t);
  for (const name of ['NUL', 'CON', 'PRN', 'AUX', 'COM1', 'LPT9', 'NUL.txt', 'con.log', 'COM1.dat', 'CON.', 'NUL ', 'PRN. ', 'aux.txt.', 'sub/nul', 'sub\\Con.md']) {
    for (const [tool, args] of [['write_file', { content: 'x' }], ['read_file', {}], ['append_file', { text: 'x' }]]) {
      assert.match(await said(ws, tool, { path: name, ...args }), WORDS, `${tool} ${JSON.stringify(name)}`);
    }
    assert.match(String(await ws.refusal('write_file', { path: name })), WORDS, `before any card: ${JSON.stringify(name)}`);
  }
  assert.deepEqual(await readdir(dir), ['ok.txt']);
});

test('names that only start like a device name are ordinary files', async (t) => {
  const { ws } = await world(t);
  for (const name of ['console.txt', 'nul-notes.txt', 'communication.md', 'auxiliary.txt', 'lpt-notes.txt', 'COM10.txt', 'data.con']) assert.match(await said(ws, 'write_file', { path: name, content: 'x' }), /^Wrote /, name);
});

test('a hidden stream of a file is neither written nor read', async (t) => {
  const { dir, ws } = await world(t);
  for (const name of ['ok.txt:hidden', 'ok.txt::$DATA', `${dir}\\ok.txt:s`, 'sub:x/a.txt']) {
    for (const [tool, args] of [['write_file', { content: 'x' }], ['read_file', {}]]) assert.match(await said(ws, tool, { path: name, ...args }), /hidden stream/, `${tool} ${name}`);
    assert.match(String(await ws.refusal('write_file', { path: name })), /hidden stream/, name);
  }
  assert.match(await said(ws, 'read_file', { path: `${dir}\\ok.txt` }), /INSIDE/, 'the colon of the drive letter is not a stream');
});

test('a reserved name is refused in any part of the path, with the less common names too', async (t) => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createWorkspace } = await import('../src/server/workspace.js');
  const dir = await mkdtemp(join(tmpdir(), 'bunny-res-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const ws = createWorkspace(dir);
  for (const path of ['NUL/file.txt', 'sub/con\\y.txt', 'COM¹', 'lpt³.log', 'CONIN$', 'conout$.txt']) {
    await assert.rejects(ws.run('write_file', { path, content: 'x' }), /reserved by Windows/, path);
  }
  assert.match(await ws.run('write_file', { path: 'console/comet.txt', content: 'x' }), /Wrote/);
});

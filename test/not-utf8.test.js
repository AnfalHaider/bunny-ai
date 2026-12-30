/** A file that would not come back byte for byte is never changed; files with a UTF-8 or UTF-16 mark keep their encoding. Invented bytes only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { startApp, post } from './helpers.js';

const WORDS = /This file is not saved as UTF-8, so I have not changed it\./;
const OLD = Buffer.from('caf\xE9\nMAX = 10\n', 'latin1');
const CALLS = [
  ['edit_file', { old_text: 'MAX = 10', new_text: 'MAX = 20' }],
  ['multi_edit', { edits: [{ old_text: 'MAX = 10', new_text: 'MAX = 20' }] }],
  ['append_file', { text: 'more' }],
  ['write_file', { content: 'new\n' }],
];

async function folder(t, files) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-enc-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(dir, name), bytes);
  return dir;
}

test('edit_file, multi_edit, append_file and write_file each refuse a Windows-1252 file and leave every byte', async (t) => {
  const dir = await folder(t, { 'old.txt': OLD });
  const ws = createWorkspace(dir);
  for (const [name, args] of CALLS) {
    const out = await ws.run(name, { path: 'old.txt', ...args }).catch((e) => e.message);
    assert.match(String(out), WORDS, name);
    assert.ok(OLD.equals(await readFile(join(dir, 'old.txt'))), `${name} changed the file`);
  }
});

const utf16 = (text, be) => { const b = Buffer.from(`\uFEFF${text}`, 'utf16le'); return be ? b.swap16() : b; };
const utf8bom = (text) => Buffer.from(`\uFEFF${text}`, 'utf8');

test('files with a mark keep it, their encoding and their line endings', async (t) => {
  const kinds = { 'eight.txt': utf8bom, 'le.txt': (s) => utf16(s, false), 'be.txt': (s) => utf16(s, true) };
  const dir = await folder(t, Object.fromEntries(Object.entries(kinds).map(([n, make]) => [n, make('café\r\nMAX = 10\r\n')])));
  const ws = createWorkspace(dir);
  for (const [name, make] of Object.entries(kinds)) {
    const now = async () => readFile(join(dir, name));
    await ws.run('edit_file', { path: name, old_text: 'MAX = 10', new_text: 'MAX = 20' });
    assert.deepEqual(await now(), make('café\r\nMAX = 20\r\n'), `${name} edit_file`);
    await ws.run('multi_edit', { path: name, edits: [{ old_text: 'café', new_text: 'crème' }] });
    assert.deepEqual(await now(), make('crème\r\nMAX = 20\r\n'), `${name} multi_edit`);
    await ws.run('append_file', { path: name, text: 'last' });
    assert.deepEqual(await now(), make('crème\r\nMAX = 20\r\nlast\r\n'), `${name} append_file`);
    await ws.run('write_file', { path: name, content: 'whole\n' });
    assert.deepEqual(await now(), make('whole\n'), `${name} write_file`);
  }
});

test('in a chat the refusal comes before any card, and no text of the file is shown', async (t) => {
  const chunk = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
  const sent = [];
  let n = 0;
  const provider = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      sent.push(raw);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const [name, args] = CALLS[n] ?? [];
      n += 1;
      res.end(chunk(name ? { tool_calls: [{ index: 0, id: `c${n}`, type: 'function', function: { name, arguments: JSON.stringify({ path: 'old.txt', ...args }) } }] } : { content: 'done' }));
    });
  });
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { provider.closeAllConnections?.(); provider.close(r); }));
  const dir = await folder(t, { 'old.txt': OLD });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${provider.address().port}/v1` });
  await post(base, '/api/folder/check', { folder: dir });
  const { body: chat } = await post(base, '/api/sessions', { title: 'enc', workMode: 'code', folder: dir, permissionMode: 'ask' });
  const res = await fetch(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'change old.txt', providerId: 'openai', model: 'gpt-4o' }), signal: AbortSignal.timeout(20_000) });
  const stream = await res.text();
  assert.doesNotMatch(stream, /event: permission/);
  assert.match(stream, WORDS);
  assert.doesNotMatch(sent.join(''), /caf/, 'the whole-file guard did not show what the file holds'); // 'caf' is only in the file, not in any call
  assert.ok(OLD.equals(await readFile(join(dir, 'old.txt'))));
});

test('UTF-16 without a mark, either byte order, is refused by every changing tool and left alone by replace', async (t) => {
  const le = Buffer.from('café\r\nMAX = 10\r\n', 'utf16le');
  const kinds = { 'le.txt': le, 'be.txt': Buffer.from(le).swap16() };
  const dir = await folder(t, { ...kinds, 'plain.txt': 'MAX = 10\n' });
  const ws = createWorkspace(dir);
  for (const [file, bytes] of Object.entries(kinds)) {
    for (const [name, args] of CALLS) {
      const out = await ws.run(name, { path: file, ...args }).catch((e) => e.message);
      assert.match(String(out), WORDS, `${name} ${file}`);
      assert.ok(bytes.equals(await readFile(join(dir, file))), `${name} changed ${file}`);
    }
  }
  const p = await ws.previewReplace({ find: 'MAX = 10', replace: 'MAX = 20' });
  assert.deepEqual(p.files.map((f) => f.path), ['plain.txt']);
});

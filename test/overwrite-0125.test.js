/**
 * v0.1.23 version A: a whole-file write over an existing file whose text is not in front of the model is refused ONCE with the current text;
 * and after a refusal (declined card, denying rule, typed limit) the end check and the nudges stay quiet: the closing line only says what is open.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { overwriteGate } from '../src/server/harness/overwrite.js';
import { startApp, post, json } from './helpers.js';

const folder = (t, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-ow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  return root;
};
const ctx = (root, b = {}, extra = {}) => ({ workMode: 'code', root, canReadFile: () => true, state: { b }, ...extra });

test('an existing non-empty file never read or written in this reply: refused once with its text; the same write again goes through', (t) => {
  const root = folder(t, { 'out/qa-report.md': '# QA\n1. coupon fails\n2. stock fails\n' });
  const c = ctx(root);
  const first = overwriteGate(c, 'write_file', { path: 'out/qa-report.md', content: 'short' });
  assert.match(first.error, /already exists/);
  assert.match(first.error, /1\. coupon fails/);
  assert.match(first.error, /write the whole file again|edit_file/);
  assert.equal(overwriteGate(c, 'write_file', { path: 'out/qa-report.md', content: 'short' }), null, 'told once');
});

test('no refusal when its text is in front of the model, or there is nothing to lose', (t) => {
  const root = folder(t, { 'a.md': 'old', 'empty.md': '', 'hidden.md': 'secret' });
  assert.equal(overwriteGate(ctx(root, { readFiles: ['a.md'] }), 'write_file', { path: 'a.md', content: 'x' }), null, 'read in this reply');
  assert.equal(overwriteGate(ctx(root, { okWrites: ['a.md'] }), 'write_file', { path: 'a.md', content: 'x' }), null, 'written in this reply');
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'new.md', content: 'x' }), null, 'does not exist');
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'empty.md', content: 'x' }), null, 'empty');
  assert.equal(overwriteGate(ctx(root), 'edit_file', { path: 'a.md', old_text: 'o', new_text: 'n' }), null, 'edit_file is not touched');
  assert.equal(overwriteGate(ctx(root, {}, { canReadFile: (p) => !/hidden/.test(p) }), 'write_file', { path: 'hidden.md', content: 'x' }), null, 'hidden by the read rules: not shown');
  assert.equal(overwriteGate(ctx(root, {}, { workMode: 'chat' }), 'write_file', { path: 'a.md', content: 'x' }), null);
});

test('a secrets file (.env, keys) is never shown; a huge file is not read whole; a long text is cut at 20000 characters', (t) => {
  const root = folder(t, { '.env': 'API_KEY=sk-live-123', 'config/credentials.json': '{"token":"x"}', 'notes.md': 'x'.repeat(30000) });
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: '.env', content: 'x' }), null, '.env: nothing shown');
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'config/credentials.json', content: 'x' }), null);
  const r = overwriteGate(ctx(root), 'write_file', { path: 'notes.md', content: 'x' });
  assert.match(r.error, /the first 20000 characters of 30000 bytes/);
  assert.ok(r.error.length < 21000 + 900, r.error.length);
  fs.writeFileSync(path.join(root, 'big.txt'), Buffer.alloc(6 * 1024 * 1024, 97));
  assert.equal(overwriteGate(ctx(root), 'write_file', { path: 'big.txt', content: 'x' }), null, 'over 5 MB: nothing shown');
});

// a refused write records nothing: no checkpoint for that reply, and a rewind never touches the file; the write that goes through after the refusal is recorded once
test('rewind record: a refused overwrite leaves no trace; the resent write is one file in the checkpoint and a rewind puts the earlier text back', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-owr-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.writeFileSync(path.join(folder, 'a.txt'), 'v1');
  const w = (content) => ({ name: 'write_file', args: { path: 'a.txt', content } });
  const steps = [{ name: 'read_file', args: { path: 'a.txt' } }, w('v2'), null, w('v3'), null, w('v3'), w('v3'), null];
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw)); const step = steps[seen.length - 1];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = step ? { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] } : { content: 'done. Not checked: nothing to run in this fixture.' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => server.close(r)));
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'Refused' });
  const set = (k, v) => fetch(`${base}/api/sessions/${session.id}/setting/${k}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: v }) });
  await set('permissionMode', 'auto'); await set('folder', folder);
  const send = (content) => fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) }).then((r) => r.text());
  const chat = async () => (await json(base, `/api/sessions/${session.id}`)).body;
  const text = () => fs.readFileSync(path.join(folder, 'a.txt'), 'utf8');
  await send('first'); assert.equal(text(), 'v2');
  await send('second');
  assert.equal(text(), 'v2', 'the write over a file from an earlier message was refused: the file is as it was');
  const afterTwo = (await chat()).messages.filter((m) => m.checkpoint);
  assert.equal(afterTwo.length, 1, 'only reply 1 has a checkpoint: a refused write records nothing');
  await send('third');
  assert.equal(text(), 'v3');
  const cps = (await chat()).messages.filter((m) => m.checkpoint);
  assert.equal(cps.length, 2); assert.equal(cps[1].checkpoint.files, 1, 'the refused write and the resent one are one file, once');
  assert.ok(seen.some((b) => JSON.stringify(b.messages).includes('already exists')), 'the refusal carried the current text');
  const r = await post(base, `/api/sessions/${session.id}/rewind`, { before: cps[1].checkpoint.id });
  assert.equal(r.status, 200); assert.equal(text(), 'v2', 'the rewind puts back the text before reply 3');
});

/** A reply that ends while a file still holds the replaced value says which, in one line. Invented folders, a scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
const edit = (path) => ['edit_file', { path, old_text: 'version 3.1.0', new_text: 'version 3.2.0' }];

async function lastReply(t, calls, words = 'done') {
  const { base } = await startApp(t, { fake: false });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {};
      if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const n = body.messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(n < calls.length ? sse({ tool_calls: [{ index: 0, id: `c${n}`, function: { name: calls[n][0], arguments: JSON.stringify(calls[n][1]) } }] }) : sse({ content: words }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-old-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const name of ['readme.md', 'setup.md']) await writeFile(join(dir, name), 'This is version 3.1.0 of the tool.\n');
  const { body: s } = await post(base, '/api/sessions', { title: 'bump', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'bump the version', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  await res.text();
  const saved = await (await fetch(`${base}/api/sessions/${s.id}`)).json();
  return saved.messages.filter((m) => m.role === 'assistant' && m.kind === 'text').at(-1).content;
}

test('a file that still holds the old value is named when the model says it is done', async (t) => {
  assert.match(await lastReply(t, [edit('readme.md')]), /Bunny's check: the text that was replaced still appears in `setup\.md`\. Bunny changed nothing there\./);
});

test('no line when every file was changed, or when the reply already names the file', async (t) => {
  assert.doesNotMatch(await lastReply(t, [edit('readme.md'), edit('setup.md')]), /Bunny's check/);
  assert.doesNotMatch(await lastReply(t, [edit('readme.md')], 'I left setup.md as it was.'), /Bunny's check/);
});

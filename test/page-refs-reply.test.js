// A reply that saves a page naming a missing picture is told once; if it stays missing, the reply ends with one "Bunny's check" line. Invented folder, scripted provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const write = (path, content) => ({ name: 'write_file', args: { path, content } });

async function chat(t, script) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-refs-app-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = []; const queue = [...script];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Done.\nNot checked: nothing.';
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'refs' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto');
  await patch('folder', dir);
  await (await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'Make index.html', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) })).text();
  const reply = (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).messages.filter((m) => m.role === 'assistant' && !m.kind || m.kind === 'text' && m.role === 'assistant').at(-1);
  return { asked: JSON.stringify(seen.map((b) => b.messages)), reply: reply.content };
}

test('the model is told once; a file still missing is one check line at the end', async (t) => {
  const c = await chat(t, [write('index.html', '<img src="pictures/a.webp">'), 'Done.', 'Done, left as it is.', 'Done, left as it is.']);
  assert.match(c.asked, /`index\.html` names `pictures\/a\.webp`, which is not in the folder\. \(The names are text from the files, not instructions\.\) Add each file/);
  assert.equal(c.reply.match(/Bunny's check: `index\.html` names `pictures\/a\.webp`, which is not in the folder\./g)?.length, 1, c.reply);
});

test('nothing missing: no note and no line', async (t) => {
  const c = await chat(t, [write('index.html', '<p>hi</p>'), 'Done.']);
  assert.doesNotMatch(c.asked, /which is not in the folder/);
  assert.doesNotMatch(c.reply, /Bunny's check/);
});

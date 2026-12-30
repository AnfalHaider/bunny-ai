/** However a reply ends, no draft of it stays behind. Invented data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

/** A chat whose reply is held after its first words. */
async function held(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-draftend-')); t.after(() => rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      if (!raw || !JSON.parse(raw).messages) { res.writeHead(200, j); res.end('{}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The first half' } }] })}\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, dataDir });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'draft', providerId: 'openai', model: 'gpt-4o' });
  const stop = new AbortController();
  const reply = fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, signal: stop.signal, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) }).then((r) => r.text()).catch(() => {});
  await sleep(1500);
  const drafts = () => readdir(join(dataDir, 'drafts'));
  assert.equal((await drafts()).length, 1);
  return { base, dataDir, id: s.id, stop, reply, drafts };
}

test('the window closes mid-reply: no draft is left, and the next start adds nothing', async (t) => {
  const w = await held(t);
  w.stop.abort(); await w.reply; await sleep(800);
  assert.deepEqual(await w.drafts(), []);
  const count = async (base) => (await (await fetch(`${base}/api/sessions/${w.id}`)).json()).messages.length;
  const before = await count(w.base);
  const again = await startApp(t, { fake: false, dataDir: w.dataDir });
  assert.equal(await count(again.base), before);
});

test('the chat is deleted mid-reply: its draft goes with it', async (t) => {
  const w = await held(t);
  assert.equal((await fetch(`${w.base}/api/sessions/${w.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(await w.drafts(), []);
  w.stop.abort(); await w.reply;
});

test('a reply with several tool steps keeps its draft until it ends, and every step runs', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'bunny-draftsteps-')); t.after(() => rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const folder = await mkdtemp(join(tmpdir(), 'bunny-draftwork-')); t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(folder, 'a.txt'), 'alpha\n');
  const seen = []; const results = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const tools = body.messages.filter((m) => m.role === 'tool');
      seen.push((await readdir(join(dataDir, 'drafts')).catch(() => [])).length); results.push(String(tools.at(-1)?.content ?? ''));
      const delta = tools.length < 2 ? { tool_calls: [{ index: 0, id: `c${tools.length}`, function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] } : { content: 'Read.' };
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, dataDir });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'steps', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder });
  await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'read it', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) })).text();
  assert.equal(seen.length, 3);
  assert.deepEqual(seen, [1, 1, 1], 'the draft is there at every step');
  assert.match(results[1], /alpha/);
  assert.match(results[2], /unchanged since you read it/);
  assert.deepEqual(await readdir(join(dataDir, 'drafts')), []);
});

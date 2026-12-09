/**
 * v0.1.17 A1 through the real chat route and the real tool runner: a provider that is busy after the first step does not end the job, and the person sees one quiet line.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
const CALL = { tool_calls: [{ index: 0, id: 'c1', function: { name: 'update_tasks', arguments: JSON.stringify({ tasks: [{ text: 'look', done: true }] }) } }] };

test('a 429 after the first step is asked again; the chat shows the quiet line and the reply finishes', async (t) => {
  const script = ['tool', 429, 'The answer is here.']; let n = 0; const hits = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      hits.push(JSON.parse(raw));
      const step = script[Math.min(n, script.length - 1)]; n += 1;
      if (typeof step === 'number') { res.writeHead(step, { ...j, 'retry-after': '0' }); res.end('{"error":{"message":"busy"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(step === 'tool' ? sse(CALL) : sse({ content: step }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-a1-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const { base } = await startApp(t, { dataDir: dir, fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'A1' });
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'look it up', providerId: 'openai', model: 'gpt-4o', workMode: 'chat' }) });
  const text = await res.text();
  assert.match(text, /Provider busy, trying again/, 'the quiet line');
  assert.match(text, /The answer is here\./, 'the reply finished');
  assert.doesNotMatch(text, /event: error/, 'no error reached the person');
  assert.equal(hits.length, 3, 'the step, the busy answer, the retry');
});

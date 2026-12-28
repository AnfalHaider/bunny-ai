// One message in every mode gets an answer: smart, auto, ask, accept and plan, each in a folder chat and in a plain chat. Invented folder, scripted provider.
// Why: a reading of a name before its declaration once ended every Auto reply empty, and no single test said so plainly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };

test('a message in every mode reaches the model and its answer is kept', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-modes-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Answer ${seen.length}.` }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  // The test starter turns Auto's second check off; a real install has it on, and it is the path that once failed.
  assert.ok((await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ autoJudgeEnabled: true }) })).ok);

  for (const [mode, plain] of ['smart', 'auto', 'ask', 'accept', 'plan'].flatMap((m) => [[m, false], [m, true]])) {
    const { body: session } = await post(base, '/api/sessions', { title: mode, ...(plain ? { workMode: 'chat' } : {}) });
    for (const [key, value] of [['permissionMode', mode], ...(plain ? [] : [['folder', dir]])]) {
      const set = await fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
      assert.ok(set.ok, `${mode}: ${key} was not set (${set.status})`);
    }
    const before = seen.length;
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'hello', providerId: 'openai', model: 'gpt-4o', workMode: plain ? 'chat' : 'code' }) });
    await res.text();
    assert.ok(seen.length > before, `${mode}${plain ? " (no folder)" : ""}: the model was never asked`);
    const last = (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).messages.at(-1);
    assert.equal(last.role, 'assistant', `${mode}: no reply was kept`);
    assert.match(last.content, /^Answer \d+\./, mode);
  }
});
